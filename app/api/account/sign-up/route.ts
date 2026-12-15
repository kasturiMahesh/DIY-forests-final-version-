// Customer sign-up. Always creates role CUSTOMER: the role is never read from the request, and no HTTP
// path can create or promote an ADMIN (admins are created only by `npm run admin:create`).
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-routes";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_PASSWORD = 200;

type FieldErrors = Partial<Record<"name" | "email" | "password", string>>;
const fail = (status: number, errors: FieldErrors, message?: string) =>
  NextResponse.json({ ok: false, errors, message }, { status });

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return fail(415, {}, "Unsupported request.");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, {}, "Invalid request.");
  }
  const { name: rawName, email: rawEmail, password } = (body ?? {}) as Record<string, unknown>;

  const name = typeof rawName === "string" ? rawName.trim() : "";
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const errors: FieldErrors = {};
  if (!name) errors.name = "Please enter your name.";
  else if (name.length > 100) errors.name = "Name is too long (100 characters maximum).";
  if (!EMAIL_RE.test(email) || email.length > 254)
    errors.email = "Please enter a valid email address.";
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  } else if (password.length > MAX_PASSWORD) {
    errors.password = `Password is too long (${MAX_PASSWORD} characters maximum).`;
  }
  if (Object.keys(errors).length) return fail(400, errors);

  try {
    await prisma.user.create({
      data: { name, email, passwordHash: await hashPassword(password as string), role: "CUSTOMER" },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return fail(409, {
        email: "An account with this email already exists. Try signing in instead.",
      });
    }
    console.error("sign-up failed", err);
    return fail(500, {}, "Something went wrong creating your account. Please try again.");
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
