import { Moon, Sun } from "lucide-react";

import { useTheme } from "@/hooks/use-theme";
import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";

export function ThemeToggle() {
  const { theme, toggleTheme, ready } = useTheme();
  const { state } = useSidebar();
  const collapsed = state === "collapsed";

  if (!ready) return null;

  return (
    <SidebarMenuButton
      onClick={toggleTheme}
      tooltip={theme === "dark" ? "Light mode" : "Dark mode"}
      className="w-full"
    >
      {theme === "dark" ? (
        <Sun className="h-4 w-4" />
      ) : (
        <Moon className="h-4 w-4" />
      )}
      {!collapsed && (
        <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
      )}
    </SidebarMenuButton>
  );
}
