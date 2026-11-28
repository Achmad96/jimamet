import { NextResponse } from "next/server";
import { getDjangoApiBase, parseJsonSafely } from "@/lib/backend-proxy";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const djangoApi = getDjangoApiBase();

    const djangoRes = await fetch(`${djangoApi}/auth/login/`, {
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
            "Login gagal.",
        },
        { status: djangoRes.status }
      );
    }

    // Build response — return non-sensitive user info in body
    const response = NextResponse.json({
      success: true,
      user: data.user,
      role: data.role,
    });

    // Store token in HttpOnly cookie (browser JS cannot read this)
    response.cookies.set({
      name: "auth_token",
      value: String(data.token || ""),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 1 week
    });

    // Store role in a separate readable cookie for middleware routing
    response.cookies.set({
      name: "auth_role",
      value: (typeof data.role === "string" && data.role) || "user",
      httpOnly: false, // Middleware needs to read this
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (err) {
    console.error("[api/auth/login] Failed:", err);
    return NextResponse.json(
      { error: "Tidak dapat terhubung ke server." },
      { status: 500 }
    );
  }
}
