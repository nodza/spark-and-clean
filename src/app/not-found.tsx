import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-[#f4f6f8] px-4 py-16">
      <section
        aria-labelledby="page-not-found-title"
        className="w-full max-w-[420px] rounded-[16px] border border-[#e3e7ed] bg-white px-6 py-8 text-center shadow-[0_16px_40px_rgba(0,11,73,0.12)]"
      >
        <h1
          id="page-not-found-title"
          className="text-[22px] font-extrabold tracking-tight text-navy"
        >
          This page is not found
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-[#6b7280]">
          The link may be mistyped, or this page may have moved.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-[#000b49] px-6 text-[14px] font-extrabold text-white transition-colors hover:bg-[#0a1a6b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
        >
          Back to homepage
        </Link>
      </section>
    </div>
  );
}
