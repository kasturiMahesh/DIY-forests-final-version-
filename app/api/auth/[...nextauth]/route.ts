// Auth.js's own endpoints only (session, csrf, credentials callback, sign-out). There is no sign-up
// and no way to create or promote a user here. Admins are created via `npm run admin:create` (CLI).
import { handlers } from "@/lib/auth";

export const { GET, POST } = handlers;
