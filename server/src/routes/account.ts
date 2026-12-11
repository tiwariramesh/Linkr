import { count, inArray, notInArray } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { auth, publicUser, type SessionUser } from '../auth.ts';
import { config } from '../config.ts';
import { db } from '../db/client.ts';
import { items, spaceMembers, spaces, user } from '../db/schema.ts';
import { HttpError, parseInput, rateLimiter, type AppEnv } from '../http.ts';
import { requireSession } from './extension.ts';
import { userSpaces } from '../lib/data.ts';
import { clearSpaceCovers } from '../lib/covers.ts';
import { repairOwnerlessSpaces } from './sharing.ts';
import { clearItemStorage } from '../lib/files.ts';
import { loadPrefs, prefsPatchSchema, savePrefs } from '../lib/prefs.ts';
import { notifyUser } from '../events.ts';

const limitAuthAttempts = rateLimiter(10, 60_000);

// Per-account lockout: 5 wrong passwords for the same username or email within 15 minutes locks
// that account's sign-in for 15 minutes, whichever address the guesses come from.
const FAIL_LIMIT = 5;
const LOCK_MS = 15 * 60_000;
const failures = new Map<string, { count: number; until: number }>();
function checkLock(key: string) {
  const entry = failures.get(key);
  if (entry && entry.count >= FAIL_LIMIT && entry.until > Date.now()) {
    const minutes = Math.ceil((entry.until - Date.now()) / 60_000);
    throw new HttpError(429, `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }
}
function noteFailure(key: string) {
  const now = Date.now();
  const entry = failures.get(key);
  const fresh = !entry || entry.until < now;
  failures.set(key, { count: fresh ? 1 : entry.count + 1, until: now + LOCK_MS });
  if (failures.size > 10_000) {
    for (const [k, v] of failures) if (v.until < now) failures.delete(k);
  }
}

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(32, 'Username must be at most 32 characters')
  .regex(/^[a-zA-Z0-9_.]+$/, 'Use only letters, numbers, dots and underscores');

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

// Better Auth sets session cookies on its own response headers; copy them onto ours.
function forwardCookies(c: Context, headers: Headers) {
  for (const cookie of headers.getSetCookie()) {
    c.header('set-cookie', cookie, { append: true });
  }
}

export function isRegistrationOpen() {
  if (config.registration === 'open') return true;
  const row = db.select({ total: count() }).from(user).get();
  return (row?.total ?? 0) === 0;
}

// Public routes: no session needed.
export const publicAccountRoutes = new Hono<AppEnv>()
  .post('/auth/login', async (c) => {
    limitAuthAttempts(c);
    const { login, password } = parseInput(
      z.object({
        login: z.string().trim().min(1, 'Username or email is required'),
        password: z.string().min(1, 'Password is required'),
      }),
      await c.req.json()
    );
    const key = login.toLowerCase();
    checkLock(key);
    const signIn = () =>
      login.includes('@')
        ? auth.api.signInEmail({ body: { email: login, password }, headers: c.req.raw.headers, returnHeaders: true })
        : auth.api.signInUsername({
            body: { username: login, password },
            headers: c.req.raw.headers,
            returnHeaders: true,
          });
    let result: Awaited<ReturnType<typeof signIn>>;
    try {
      result = await signIn();
    } catch (err) {
      noteFailure(key);
      throw err;
    }
    if (!result.response?.user) {
      noteFailure(key);
      throw new HttpError(401, 'Invalid username or password');
    }
    failures.delete(key);
    forwardCookies(c, result.headers);
    return c.json({ user: publicUser(result.response.user as SessionUser) });
  })
  .post('/auth/register', async (c) => {
    limitAuthAttempts(c);
    if (!isRegistrationOpen()) {
      throw new HttpError(403, 'Registration is closed on this Linkr server');
    }
    const input = parseInput(
      z.object({ username: usernameSchema, email: z.email('Enter a valid email address'), password: passwordSchema }),
      await c.req.json()
    );
    const result = await auth.api.signUpEmail({
      body: {
        name: input.username,
        email: input.email.toLowerCase(),
        password: input.password,
        username: input.username,
        displayUsername: input.username,
      },
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    forwardCookies(c, result.headers);
    return c.json({ user: publicUser(result.response.user as SessionUser) }, 201);
  })
  .post('/auth/logout', async (c) => {
    const result = await auth.api.signOut({ headers: c.req.raw.headers, returnHeaders: true }).catch(() => null);
    if (result) forwardCookies(c, result.headers);
    return c.body(null, 204);
  });

// Routes for the signed-in user.
export const accountRoutes = new Hono<AppEnv>()
  .get('/me', (c) =>
    c.json({ user: publicUser(c.var.user), spaces: userSpaces(c.var.user.id), prefs: loadPrefs(c.var.user.id) })
  )
  // A browser-extension token can't change the account.
  .use('/me/*', async (c, next) => {
    requireSession(c);
    await next();
  })
  .use('/me', async (c, next) => {
    if (c.req.method !== 'GET') requireSession(c);
    await next();
  })
  // Preferences that follow the account across devices (which optional features are on).
  .get('/me/prefs', (c) => c.json(loadPrefs(c.var.user.id)))
  .patch('/me/prefs', async (c) => {
    const prefs = savePrefs(c.var.user.id, parseInput(prefsPatchSchema, await c.req.json()));
    notifyUser(c.var.user.id, { type: 'prefs' });
    return c.json(prefs);
  })
  .patch('/me/username', async (c) => {
    const { username } = parseInput(z.object({ username: usernameSchema }), await c.req.json());
    await auth.api.updateUser({
      body: { username, displayUsername: username } as Record<string, string>,
      headers: c.req.raw.headers,
    });
    return c.body(null, 204);
  })
  .patch('/me/name', async (c) => {
    const { name } = parseInput(
      z.object({ name: z.string().trim().min(1, 'Enter a name').max(80, 'That name is too long') }),
      await c.req.json()
    );
    await auth.api.updateUser({ body: { name }, headers: c.req.raw.headers });
    return c.json({ name });
  })
  .patch('/me/password', async (c) => {
    const input = parseInput(
      z.object({ currentPassword: z.string().min(1, 'Current password is required'), newPassword: passwordSchema }),
      await c.req.json()
    );
    const result = await auth.api.changePassword({
      body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    forwardCookies(c, result.headers);
    return c.body(null, 204);
  })
  .delete('/me', async (c) => {
    const { password } = parseInput(
      z.object({ password: z.string().min(1, 'Enter your password to confirm') }),
      await c.req.json()
    );
    // Better Auth checks the password before deleting; memberships go with the user (ON DELETE CASCADE).
    const result = await auth.api.deleteUser({ body: { password }, headers: c.req.raw.headers, returnHeaders: true });
    // Spaces nobody belongs to any more are deleted with their contents.
    const orphaned = db
      .select({ id: spaces.id })
      .from(spaces)
      .where(notInArray(spaces.id, db.select({ id: spaceMembers.spaceId }).from(spaceMembers)))
      .all()
      .map((row) => row.id);
    if (orphaned.length) {
      const itemIds = db
        .select({ id: items.id })
        .from(items)
        .where(inArray(items.spaceId, orphaned))
        .all()
        .map((row) => row.id);
      db.delete(spaces).where(inArray(spaces.id, orphaned)).run();
      clearItemStorage(itemIds);
      clearSpaceCovers(orphaned);
    }
    // Shared spaces the account owned stay with their other members.
    repairOwnerlessSpaces();
    forwardCookies(c, result.headers);
    return c.body(null, 204);
  });
