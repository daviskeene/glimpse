import type { ReactNode } from "react";
import Header from "./Header";
import HealthProvider from "./HealthProvider";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <HealthProvider>
      <div className="flex min-h-screen flex-col">
        <Header />
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-24 pt-10 sm:pt-16">{children}</main>
        <footer className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-5 py-8 text-[13px] text-fg-3 sm:flex-row sm:justify-between">
          <p>
            Glimpse is open source under the MIT license, and the{" "}
            <a
              className="underline decoration-line-strong underline-offset-4 transition-colors hover:text-fg"
              href="https://github.com/daviskeene/glimpse"
              target="_blank"
              rel="noopener noreferrer"
            >
              source is on GitHub
            </a>
            .
          </p>
          <p>
            Built by{" "}
            <a
              className="transition-colors hover:text-fg"
              href="https://daviskeene.com"
              target="_blank"
              rel="noopener noreferrer"
            >
              Davis Keene
            </a>
          </p>
        </footer>
      </div>
    </HealthProvider>
  );
}
