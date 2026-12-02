/* eslint-disable @next/next/no-img-element */
import Link from "next/link";

/** Lockup on dark at 28px tall; mark only on narrow screens. */
export function Logo({ href = "/", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link href={href} className="logo" aria-label="DescentForge home">
      {compact ? (
        <img src="/brand/df-mark-on-dark.svg" alt="" width={28} height={28} />
      ) : (
        <>
          <img src="/brand/df-lockup-on-dark.svg" alt="" height={28} width={194} className="hide-sm" />
          <img src="/brand/df-mark-on-dark.svg" alt="" width={28} height={28} style={{ display: "none" }} className="show-sm" />
        </>
      )}
      <span className="sr-only">DescentForge</span>
    </Link>
  );
}
