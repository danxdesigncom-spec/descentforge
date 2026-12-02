"use client";

import { api } from "./api";

export function SignOutButton() {
  return (
    <button
      type="button"
      className="btn btn-sm"
      onClick={async () => {
        await api("/api/auth/signout", { body: {} });
        window.location.href = "/";
      }}
    >
      Sign out
    </button>
  );
}
