import { env } from "cloudflare:workers";
import { Form, redirect } from "react-router";
import type { Route } from "./+types/dev-login";
import { Button, Field } from "~/components/ui";
import { createSession, createUser } from "~/lib/auth.server";
import { db, type User } from "~/lib/db.server";

// Fake sign-in for local development only. Requires DEV_LOGIN=1 in .dev.vars AND the Vite dev server.
function guard() {
  if (!(import.meta.env.DEV && env.DEV_LOGIN === "1")) throw new Response("Not found", { status: 404 });
}

export async function loader() {
  guard();
  const users = await db().prepare("SELECT email, name, role FROM users ORDER BY email").all<Pick<User, "email" | "name" | "role">>();
  return { users: users.results };
}

export async function action({ request }: Route.ActionArgs) {
  guard();
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!email) return null;
  let user = await db().prepare("SELECT * FROM users WHERE email = ?1").bind(email).first<User>();
  if (!user) {
    user = await createUser({ email, name: String(form.get("name") ?? "").trim() || email.split("@")[0], role: form.get("role") === "admin" ? "admin" : "staff" });
  }
  const next = new URL(request.url).searchParams.get("next") ?? "/";
  return redirect(next.startsWith("/") ? next : "/", { headers: { "Set-Cookie": await createSession(user.id) } });
}

export default function DevLogin({ loaderData }: Route.ComponentProps) {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-3xl font-bold uppercase">Dev login</h1>
      <p className="mb-4 text-muted">Creates the user if it does not exist. Local only.</p>
      <Form method="post" className="flex flex-col gap-3">
        <Field label="Email">
          <input name="email" type="email" required defaultValue="ash@example.com" list="known" />
          <datalist id="known">
            {loaderData.users.map((u) => (
              <option key={u.email} value={u.email}>
                {u.name} ({u.role})
              </option>
            ))}
          </datalist>
        </Field>
        <Field label="Name (for new users)">
          <input name="name" defaultValue="Ash" />
        </Field>
        <Field label="Role (for new users)">
          <select name="role" defaultValue="admin">
            <option value="admin">Admin</option>
            <option value="staff">Staff</option>
          </select>
        </Field>
        <Button type="submit">Sign in</Button>
      </Form>
    </main>
  );
}
