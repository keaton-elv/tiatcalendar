import { createContext } from "react-router";
import type { User } from "~/lib/db.server";

export const userContext = createContext<User | null>(null);
