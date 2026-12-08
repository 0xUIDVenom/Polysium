import { useQuery, useQueryClient } from "@tanstack/react-query";
import { socialSource } from "@/lib/social/store";
import type { Address } from "@/lib/social/types";

const key = ["polysium-social"] as const;

export function useSocialRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: key });
}

export function useCalls(marketId?: string) {
  return useQuery({
    queryKey: [...key, "calls", marketId ?? "all"],
    queryFn: () => socialSource().listCalls(marketId),
    refetchInterval: marketId ? 10_000 : false,
  });
}

export function useComments(marketId: string) {
  return useQuery({
    queryKey: [...key, "comments", marketId],
    queryFn: () => socialSource().listComments(marketId),
    refetchInterval: 10_000,
  });
}

export function useHolders(marketId: string) {
  return useQuery({ queryKey: [...key, "holders", marketId], queryFn: () => socialSource().holders(marketId), refetchInterval: 10_000 });
}

export function useActivity(marketId?: string) {
  return useQuery({ queryKey: [...key, "activity", marketId ?? "all"], queryFn: () => socialSource().activity(marketId), refetchInterval: 10_000 });
}

export function useProfile(id: string) {
  return useQuery({ queryKey: [...key, "profile", id], queryFn: () => socialSource().profile(id) });
}

export function useFeed(mode: "following" | "global") {
  return useQuery({ queryKey: [...key, "feed", mode], queryFn: () => socialSource().feed(mode) });
}

export function useLeaderboard() {
  return useQuery({ queryKey: [...key, "leaders"], queryFn: () => socialSource().leaderboard() });
}

export function useCallerBoard() {
  return useQuery({ queryKey: [...key, "callers"], queryFn: () => socialSource().callerBoard() });
}

export function useNotifications() {
  return useQuery({ queryKey: [...key, "notes"], queryFn: () => socialSource().notifications() });
}

export function useFollowing(address?: Address) {
  return useQuery({
    queryKey: [...key, "follow", address ?? ""],
    queryFn: () => (address ? socialSource().isFollowing(address) : false),
    enabled: Boolean(address),
  });
}
