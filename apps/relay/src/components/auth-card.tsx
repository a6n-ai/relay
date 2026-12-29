import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { VStack } from "@astryxdesign/core/Layout";
import { cn } from "@foundry/ui/cn";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Link } from "@tanstack/react-router";
import type { ChangeEvent, ComponentProps, ReactNode } from "react";
import { DOCS_BASE } from "../shared/site";
import { Button, type ButtonProps } from "./kit/button";
import { RelayTheme } from "./astryx/relay-theme";
import { RelayMark } from "./relay-mark";

export function AuthTitle({ children }: { children: ReactNode }) {
  return (
    <Heading level={2} accessibilityLevel={1} justify="center">
      {children}
    </Heading>
  );
}

export function AuthText({ children }: { children: ReactNode }) {
  return (
    <Text as="p" color="secondary" justify="center">
      {children}
    </Text>
  );
}

export function AuthButton(props: ButtonProps) {
  return <Button size="lg" fullWidth {...props} />;
}

export function AuthForm({ className, ...props }: ComponentProps<"form">) {
  return <form className={["flex flex-col gap-3", className].filter(Boolean).join(" ")} {...props} />;
}

// The label is for screen readers; the placeholder is the visible hint.
export function AuthField({ label, id, name, value, onChange, autoFocus, required, disabled, ...input }: Omit<ComponentProps<"input">, "size" | "value"> & { label: string; id: string; value: string }) {
  return (
    <TextInput
      // autoComplete, maxLength, inputMode and the other native attributes go through to the input.
      {...(input as object)}
      id={id}
      htmlName={name}
      label={label}
      isLabelHidden
      size="lg"
      width="100%"
      value={value}
      onChange={(_: string, e: ChangeEvent<HTMLInputElement>) => onChange?.(e)}
      hasAutoFocus={autoFocus}
      isRequired={required}
      isDisabled={disabled}
    />
  );
}

export const authLink = "rounded-sm text-center text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function AuthLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cn(authLink, className)} {...props} />;
}

// Astryx's login-card template, shared by sign in, invite, password and connect.
export function AuthCard({ title, subtitle, children, footer }: { title?: string; subtitle?: string; children?: ReactNode; footer?: ReactNode }) {
  return (
    <RelayTheme>
      <div className="admin-ui min-h-svh bg-background text-foreground">
        <Center axis="both" padding={6} role="main" minHeight="100svh">
          <VStack gap={4} hAlign="center" width="100%" maxWidth={400}>
            <RelayMark />
            <Card padding={8} width="100%">
              <VStack gap={4} hAlign="stretch">
                {title ? (
                  <VStack gap={1} hAlign="center">
                    <AuthTitle>{title}</AuthTitle>
                    {subtitle ? <AuthText>{subtitle}</AuthText> : null}
                  </VStack>
                ) : null}
                {children}
                {footer ? (
                  <Text as="p" type="supporting" color="secondary" justify="center">
                    {footer}
                  </Text>
                ) : null}
              </VStack>
            </Card>
            <a href={`${DOCS_BASE}/`} className={authLink}>
              Docs
            </a>
          </VStack>
        </Center>
      </div>
    </RelayTheme>
  );
}
