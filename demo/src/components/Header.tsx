import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";

const link = "text-[14px] text-fg-2 transition-colors hover:text-fg";

export default function Header() {
  return (
    <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5">
      <NavLink to="/" className="text-[15px] font-semibold tracking-[-0.01em] text-fg">
        Glimpse
      </NavLink>
      <nav className="flex items-center gap-6">
        <NavLink to="/docs" className={({ isActive }) => cn(link, isActive && "text-fg")}>
          Docs
        </NavLink>
        <a href="https://github.com/daviskeene/glimpse" target="_blank" rel="noopener noreferrer" className={link}>
          GitHub
        </a>
      </nav>
    </header>
  );
}
