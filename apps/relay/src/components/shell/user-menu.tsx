import { Avatar } from "@astryxdesign/core/Avatar";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { localStore } from "@foundry/ui/safe-storage";
import Check from "lucide-react/icons/check";
import { useEffect, useState } from "react";
import { authOptionsFn } from "../../console/shell.fns";
import { useSignOut } from "./sign-out";
import { PASSWORD_MARKER, PasswordDialog } from "./password-dialog";
import { LINK_MARKER, SignInMethodsDialog } from "./sign-in-methods-dialog";
import { resolveTheme, THEME_KEY, type ThemePref } from "./theme";

const isPref = (v: string | null): v is ThemePref => v === "dark" || v === "light" || v === "system";

function apply(pref: ThemePref) {
  const dark = resolveTheme(pref, matchMedia("(prefers-color-scheme: dark)").matches) === "dark";
  document.documentElement.classList.toggle("dark", dark);
}

export function UserMenu({ email }: { email: string; name?: string }) {
  const signOut = useSignOut();
  const { isCollapsed } = useSideNavCollapse();
  const [pref, setPref] = useState<ThemePref>("dark");
  const [google, setGoogle] = useState(false);
  const [methodsOpen, setMethodsOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  useEffect(() => {
    authOptionsFn().then((o) => setGoogle(o.google), () => {});
    // A failed link redirects back here with the marker and ?error=.
    const search = new URLSearchParams(window.location.search);
    if (search.has(LINK_MARKER)) setMethodsOpen(true);
    if (search.has(PASSWORD_MARKER)) setPasswordOpen(true);
  }, []);

  useEffect(() => {
    const stored = localStore.get(THEME_KEY);
    setPref(isPref(stored) ? stored : "dark");
  }, []);

  useEffect(() => {
    if (pref !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [pref]);

  function choose(next: string) {
    if (!isPref(next)) return;
    setPref(next);
    localStore.set(THEME_KEY, next);
    apply(next);
  }

  const theme = (["dark", "light", "system"] as const).map((v) => ({
    label: `${v[0].toUpperCase()}${v.slice(1)}`,
    onClick: () => choose(v),
    endContent: pref === v ? <Check className="size-4" /> : undefined,
  }));

  return (
    <div>
      <DropdownMenu
        placement="above"
        hasChevron={!isCollapsed}
        button={isCollapsed ? { label: "User menu", variant: "ghost", isIconOnly: true, icon: <Avatar name={email} size="xsm" /> } : { label: "User menu", variant: "ghost", children: email }}
        items={[
          { type: "section", title: "Theme", items: theme },
          { type: "divider" },
          { label: "Password", onClick: () => setPasswordOpen(true) },
          ...(google ? [{ label: "Sign-in methods", onClick: () => setMethodsOpen(true) }] : []),
          { label: "Sign out", onClick: signOut },
        ]}
      />
      {passwordOpen ? <PasswordDialog onOpenChange={setPasswordOpen} /> : null}
      {methodsOpen ? <SignInMethodsDialog onOpenChange={setMethodsOpen} /> : null}
    </div>
  );
}
