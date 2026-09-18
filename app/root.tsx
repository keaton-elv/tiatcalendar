import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import type { Route } from "./+types/root";
import { userContext } from "./context";
import { getUserFromRequest } from "./lib/auth.server";
import "./app.css";

export const meta: Route.MetaFunction = () => [{ title: "staff.tiat" }];

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@300;400;500;600&display=swap",
  },
];

// Loads the signed-in user (if any) into context for every route. Enforcement happens in the app layout.
const loadUser: Route.MiddlewareFunction = async ({ request, context }) => {
  context.set(userContext, await getUserFromRequest(request));
};
export const middleware: Route.MiddlewareFunction[] = [loadUser];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "Something broke";
  let details = "an unexpected error occurred";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "Not found" : `Error ${error.status}`;
    details = error.status === 404 ? "that page doesn't exist" : (typeof error.data === "string" && error.data) || error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-4xl font-semibold">{message.toLowerCase()}</h1>
      <p className="mt-2 text-muted">{details}</p>
      <a href="/" className="mt-6 inline-block underline">
        ← back to the week
      </a>
      {stack && (
        <pre className="mt-6 overflow-x-auto border border-line p-3 text-xs">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
