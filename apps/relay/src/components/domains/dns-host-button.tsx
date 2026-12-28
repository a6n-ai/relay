import { Button } from "@foundry/ui/admin/button";

type Host = { provider: string | null; zone: string } | null;

/** Opens the page where the records are added, for the DNS providers that have a link to it. */
export function DnsHostButton({ host }: { host: Host }) {
  if (host?.provider !== "Cloudflare") return null;
  return (
    <Button variant="outline" render={<a href={`https://dash.cloudflare.com/?to=/:account/${host.zone}/dns/records`} target="_blank" rel="noreferrer" />}>
      Open Cloudflare
    </Button>
  );
}

/** Sends the owner to their DNS provider to approve the records, which brings them back to this page. */
export function AutoSetupButton({ url }: { url: string | null }) {
  return url ? <Button render={<a href={url} />}>Set up automatically</Button> : null;
}
