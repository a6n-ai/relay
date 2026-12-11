import type { ConsoleRouter } from "@foundry/ui/admin/router";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";

// The kit imports no router; this is the one it draws links and reads the URL through.
export const consoleRouter: ConsoleRouter = {
  Link: ({ to, search, replace, ...rest }) => <Link to={to as never} search={search as never} replace={replace} {...rest} />,
  useSearch: () => useSearch({ strict: false }) as Record<string, unknown>,
  usePathname: () => useRouterState({ select: (s) => s.location.pathname }),
  useNavigate: () => {
    const navigate = useNavigate();
    return ({ to, search, replace }) => void navigate({ to: (to ?? ".") as never, search: search as never, replace });
  },
};
