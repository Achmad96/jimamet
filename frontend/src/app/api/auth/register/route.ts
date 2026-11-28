import { NextResponse } from "next/server";
import { getDjangoApiBase, parseJsonSafely } from "@/lib/backend-proxy";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const djangoApi = getDjangoApiBase();

    const djangoRes = await fetch(`${djangoApi}/auth/register/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await parseJsonSafely(djangoRes);

    if (!djangoRes.ok) {
      return NextResponse.json(
        {
          error:
            (typeof data.error === "string" && data.error) ||
            (typeof data.detail === "string" && data.detail) ||
            "Registrasi gagal.",
        },
        { status: djangoRes.status }
      );
    }

    // Build response
    const response = NextResponse.json({
      success: true,
      user: data.user,
      role: (typeof data.role === "string" && data.role) || "user",
    });

    // Set auth cookie if token is returned on registration
    if (typeof data.token === "string" && data.token) {
      response.cookies.set({
        name: "auth_token",
        value: data.token,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });

      response.cookies.set({
        name: "auth_role",
        value: (typeof data.role === "string" && data.role) || "user",
        httpOnly: false,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
    }

    return response;
  } catch (err) {
    console.error("[api/auth/register] Failed:", err);
    return NextResponse.json(
      { error: "Tidak dapat terhubung ke server." },
      { status: 500 }
    );
  }
}
