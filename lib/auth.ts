import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import type { Role } from "@prisma/client";
import { hashPassword, verifyPassword } from "./password";
import { prisma } from "./prisma";
import { refreshAuthToken } from "./auth-token";

// Auth.js v5 reads AUTH_URL / AUTH_SECRET. This project's env names are NEXTAUTH_URL / NEXTAUTH_SECRET,
// so map them across (an explicit AUTH_* value, if someone sets one, wins).
process.env.AUTH_URL ??= process.env.NEXTAUTH_URL;
process.env.AUTH_SECRET ??= process.env.NEXTAUTH_SECRET;

declare module "next-auth" {
  interface User {
    role: Role;
  }
  interface Session {
    user: { id: string; role: Role } & DefaultSession["user"];
    /** ADMIN sessions only: this sign-in's AdminSignIn id (its second step is checked in lib/admin.ts). */
    adminSignInId?: string;
  }
}
declare module "@auth/core/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
    /** When this sign-in happened (ms). A password change after it invalidates the token. */
    signedInAt?: number;
    /** ADMIN tokens only: the AdminSignIn row of this sign-in (lib/admin-two-factor.ts). */
    adminSignInId?: string;
  }
}

// Verified against when the email is unknown, so "no such user" and "wrong password" take similar time.
const DUMMY_HASH_PROMISE = hashPassword("not-a-real-password");

/**
 * Credentials sign-in with JWT sessions. The role travels inside the JWT, so later phases can gate
 * routes (middleware, route handlers) with `auth()` without a database lookup on every request.
 * Pages: /account/sign-in (custom). Sign-up is a separate Route Handler that only creates CUSTOMERs.
 * No OAuth.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  // Behind the load balancer (TLS ends there): trust its Host / X-Forwarded-* headers when AUTH_TRUST_HOST is
  // "true" (required in production by lib/env-check.ts), and always mark cookies Secure in production.
  trustHost: process.env.AUTH_TRUST_HOST === "true" ? true : undefined,
  useSecureCookies: process.env.NODE_ENV === "production",
  pages: { signIn: "/account/sign-in" }, // our own page replaces the Auth.js default
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email =
          typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (!email || !password) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) {
          await verifyPassword(password, await DUMMY_HASH_PROMISE);
          return null;
        }
        if (!(await verifyPassword(password, user.passwordHash))) return null;

        await prisma.user.update({ where: { id: user.id }, data: { lastSignInAt: new Date() } });
        return { id: user.id, email: user.email, name: user.name, role: user.role };
      },
    }),
  ],
  callbacks: {
    // `user` is only present at sign-in; copy id + role into the token once and stamp the sign-in time.
    // On every later request the token is checked against User.passwordChangedAt: a password change (forgot
    // password) signs out every session that signed in before it. Returning null clears the session cookie.
    // (The admin role is still re-checked from the database separately, in lib/admin.ts.)
    // An ADMIN sign-in also gets an AdminSignIn row: until its second step (authenticator code) is done, no admin
    // page or action works (lib/admin.ts). An ADMIN token without one (signed in before two-step sign-in existed)
    // is signed out, so that admin signs in again and is asked for a code. (Logic: lib/auth-token.ts.)
    jwt: ({ token, user }) => refreshAuthToken(token, user),
    session({ session, token }) {
      if (token.id) session.user.id = token.id;
      if (token.role) session.user.role = token.role;
      if (token.adminSignInId) session.adminSignInId = token.adminSignInId;
      return session;
    },
  },
});
