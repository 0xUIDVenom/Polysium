import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useAccount, useWalletClient } from "wagmi";
import { toast } from "sonner";
import { Shell } from "@/components/shell";
import { Avatar, CallCard } from "@/components/social/ui";
import { useCalls, useProfile, useSocialRefresh } from "@/lib/social/hooks";
import { socialSource } from "@/lib/social/store";
import { readSocialProfile, saveSocialProfile } from "@/lib/social/api.server";
import { plain, profileMessage, shareOnX } from "@/lib/social/messages";
import { demoMode } from "@/lib/demo";
import { usePrivy } from "@privy-io/react-auth";
import { privyEnabled } from "@/lib/privy";
import { DEMO_YOU } from "@/lib/social/types";
import { callerStats } from "@/lib/social/score";

export const Route = createFileRoute("/profile/$address")({
  head: () => ({ meta: [{ title: "Profile · Polysium" }] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { address } = Route.useParams();
  const profile = useProfile(address);
  const calls = useCalls();
  const refresh = useSocialRefresh();
  const [bio, setBio] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(false);
  const live = useQuery({
    queryKey: ["live-profile", address],
    queryFn: () => readSocialProfile({ data: address }),
    enabled: !demoMode && address.startsWith("0x"),
  });
  const account = useAccount();
  const { data: wallet } = useWalletClient();
  if (profile.isFetched && !profile.data && !address.startsWith("0x") && demoMode) throw notFound();
  const row = profile.data;
  if (demoMode && !row) return <Shell><div className="shimmer h-40 rounded-xl" /></Shell>;
  if (!demoMode && address.startsWith("0x")) {
    const saved = live.data?.profile;
    const name = saved?.displayName || `${address.slice(0, 6)}…${address.slice(-4)}`;
    const own = account.address?.toLowerCase() === address.toLowerCase();
    return (
      <Shell>
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center gap-3">
            <Avatar address={address as `0x${string}`} className="size-16 text-sm" />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-semibold">{name}</h1>
              <p className="text-xs text-faint tabular-nums">{address}</p>
              {saved?.xHandle ? <p className="text-sm text-glow">@{saved.xHandle} · X linked</p> : null}
            </div>
          </div>
          <p className="mt-3 text-sm text-muted">{saved?.bio || "No bio saved."}</p>
          <p className="mt-2 text-sm text-muted">Joined {saved?.joined ? new Date(saved.joined).toLocaleDateString() : "—"}</p>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl border border-line bg-surface p-3"><p className="text-xs text-faint">Realized PnL</p><p className="mt-1 font-semibold tabular-nums">—</p></div>
            <div className="rounded-xl border border-line bg-surface p-3"><p className="text-xs text-faint">Unrealized PnL</p><p className="mt-1 font-semibold tabular-nums">—</p></div>
          </div>
          <p className="mt-3 text-sm text-muted">Positions and trade history appear from onchain events after the exchange is deployed. Nothing here is estimated.</p>
          <h2 className="mt-6 text-lg font-semibold">Comments</h2>
          <div className="mt-3 space-y-2">
            {(live.data?.comments ?? []).map((comment) => (
              <p key={comment.id} className="rounded-xl border border-line p-3 text-sm break-words">{comment.body}</p>
            ))}
            {!live.data?.comments.length ? <p className="text-sm text-muted">No comments.</p> : null}
          </div>
          {own ? (
            <form
              className="mt-4 space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void (async () => {
                  if (!wallet || !account.address) return;
                  const message = profileMessage(plain(name, 32), plain(bio, 160));
                  const signature = await wallet.signMessage({ message });
                  const result = await saveSocialProfile({
                    data: { address: account.address, signature, name, bio },
                  });
                  if (result.error) toast.error(result.error);
                  else void live.refetch();
                })();
              }}
            >
              <input value={name} maxLength={32} onChange={(event) => setName(event.target.value)} placeholder="Display name" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm" />
              <textarea value={bio} maxLength={160} onChange={(event) => setBio(event.target.value)} placeholder="Bio" className="h-20 w-full rounded-xl border border-line bg-surface p-3 text-sm" />
              <button className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink">Save profile</button>
            </form>
          ) : null}
          {own && privyEnabled ? <XLink /> : null}
          {own && !privyEnabled ? <p className="mt-3 text-sm text-muted">X linking is off in this build.</p> : null}
          <button className="mt-4 min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => shareOnX(name, `${window.location.origin}/profile/${address}`)}>Share on X</button>
        </div>
      </Shell>
    );
  }
  if (!row) throw notFound();
  const mine = (calls.data ?? []).filter((call) => call.author === row.address);
  const stats = callerStats(mine.map((call) => ({ status: call.status, entry: call.entryPrice, mark: call.entryPrice })));
  const own = row.address === DEMO_YOU;
  return (
    <Shell>
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center gap-3">
          <Avatar address={row.address} className="size-16 text-sm" />
          <div>
            <h1 className="text-2xl font-semibold">{row.handle}</h1>
            <p className="text-xs text-faint tabular-nums">{row.address}</p>
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">{row.bio}</p>
        <p className="mt-2 text-sm text-muted">{row.followers} followers · {row.following} following</p>
        {!own && demoMode ? (
          <button
            className="mt-3 h-9 rounded-lg border border-line px-3 text-sm font-semibold"
            onClick={() => {
              if (socialSource().isFollowing(row.address)) socialSource().unfollow(row.address);
              else socialSource().follow(row.address);
              refresh();
            }}
          >
            {socialSource().isFollowing(row.address) ? "Following" : "Follow"}
          </button>
        ) : null}
        <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
          <Stat label="Caller score" value={stats.score == null ? "—" : String(stats.score)} />
          <Stat label="Win rate" value={`${Math.round(stats.winRate * 100)}%`} />
          <Stat label="Streak" value={String(stats.streak)} />
        </div>
        {own ? (
          <div className="mt-4 rounded-xl border border-line p-3 text-sm">
            <p className="font-semibold">Referral</p>
            <p className="mt-1 text-muted">{socialSource().referrals()} joined with your link.</p>
            <p className="mt-1 break-all text-xs text-faint">?ref={row.handle}</p>
            {editing ? (
              <form
                className="mt-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const result = socialSource().saveProfile({ bio });
                  if (result.error) return;
                  setEditing(false);
                  refresh();
                }}
              >
                <textarea value={bio} maxLength={160} onChange={(event) => setBio(event.target.value)} className="h-20 w-full rounded-lg border border-line bg-bg p-2" />
                <button className="mt-2 h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-ink">Save</button>
              </form>
            ) : (
              <button className="mt-2 text-glow" onClick={() => { setBio(row.bio); setEditing(true); }}>Edit</button>
            )}
          </div>
        ) : null}
        <h2 className="mt-6 text-lg font-semibold">Calls</h2>
        <div className="mt-3 space-y-3">{mine.map((call) => <CallCard key={call.id} call={call} />)}</div>
      </div>
    </Shell>
  );
}

function XLink() {
  const { user, linkTwitter } = usePrivy();
  const x = user?.linkedAccounts.find((account) => account.type === "twitter_oauth");
  const username = x && "username" in x ? x.username : null;
  return (
    <div className="mt-3">
      {username ? (
        <p className="text-sm text-glow">@{username} · X linked</p>
      ) : (
        <button className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => linkTwitter()}>Link X</button>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs text-faint">{label}</p>
      <p className="mt-1 font-semibold tabular-nums">{value}</p>
    </div>
  );
}
