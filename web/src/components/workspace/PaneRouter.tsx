import { useEffect, type ReactNode } from 'react';
import {
  MemoryRouter,
  Outlet,
  UNSAFE_DataRouterContext,
  UNSAFE_DataRouterNavigationContext,
  UNSAFE_DataRouterStateContext,
  UNSAFE_LocationContext,
  UNSAFE_RouteContext,
  useLocation,
  useNavigate,
  useRoutes,
  type RouteObject,
} from 'react-router';
import { spacePages } from '@/routes';
import { registerNavigator, syncLocation, type PaneId } from '@/store/workspace';

// The second pane has a router of its own, so its pages (which read their place from the router)
// work exactly as in the first pane while the address bar stays with the first. The surrounding
// router's contexts are cleared first: React Router doesn't allow one router inside another, and
// links in here must move this pane, not the address bar.

// Follows this pane's router into the tab list, and lets the workspace move it.
export function PaneSync({ pane }: { pane: PaneId }) {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    registerNavigator(pane, (to) => (typeof to === 'number' ? navigate(to) : navigate(to)));
    return () => registerNavigator(pane, null);
  }, [pane, navigate]);
  useEffect(() => {
    syncLocation(pane, location.pathname + location.search);
  }, [pane, location.pathname, location.search]);
  return null;
}

const routes: RouteObject[] = [
  {
    path: '/',
    element: (
      <>
        <PaneSync pane={1} />
        <Outlet />
      </>
    ),
    children: [{ path: 's/:spaceId', children: spacePages }],
  },
];

function Routes() {
  return useRoutes(routes);
}

function Detached({ children }: { children: ReactNode }) {
  return (
    <UNSAFE_DataRouterContext.Provider value={null}>
      <UNSAFE_DataRouterStateContext.Provider value={null}>
        <UNSAFE_DataRouterNavigationContext.Provider value={null}>
          <UNSAFE_LocationContext.Provider value={null as never}>
            <UNSAFE_RouteContext.Provider value={{ outlet: null, matches: [], isDataRoute: false }}>
              {children}
            </UNSAFE_RouteContext.Provider>
          </UNSAFE_LocationContext.Provider>
        </UNSAFE_DataRouterNavigationContext.Provider>
      </UNSAFE_DataRouterStateContext.Provider>
    </UNSAFE_DataRouterContext.Provider>
  );
}

export function PaneRouter({ initialPath }: { initialPath: string }) {
  return (
    <Detached>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes />
      </MemoryRouter>
    </Detached>
  );
}
