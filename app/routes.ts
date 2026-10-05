import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  layout("routes/app-layout.tsx", [
    index("routes/week.tsx"),
    route("me", "routes/me.tsx"),
    route("timesheet", "routes/timesheet.tsx"),
    route("events/new", "routes/event-new.tsx"),
    route("events/:id", "routes/event.tsx"),
    route("events/:id/edit", "routes/event-edit.tsx"),
  ]),
  route("login", "routes/login.tsx"),
  route("logout", "routes/logout.tsx"),
  route("auth/google", "routes/auth-google.tsx"),
  route("auth/callback", "routes/auth-callback.tsx"),
  route("dev/login", "routes/dev-login.tsx"),
  route("shifts/:id.ics", "routes/shift-ics.tsx"),
  route("ics/:token.ics", "routes/ics-mine.tsx"),
  route("ics/:token/all.ics", "routes/ics-all.tsx"),
] satisfies RouteConfig;
