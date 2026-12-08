import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { Avatar, CallCard } from "@/components/social/ui";
import { useCalls, useProfile, useSocialRefresh } from "@/lib/social/hooks";
import { socialSource } from "@/lib/social/store";
import { demoMode } from "@/lib/demo";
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
  const [editing, setEditing] = useState(false);
  if (profile.isFetched && !profile.data && !address.startsWith("0x")) throw notFound();
  const row = profile.data;
  if (!row) return <Shell><div className="shimmer h-40 rounded-xl" /></Shell>;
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs text-faint">{label}</p>
      <p className="mt-1 font-semibold tabular-nums">{value}</p>
    </div>
  );
}
