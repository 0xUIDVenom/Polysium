export type Side = "yes" | "no" | "up" | "down";

export type CommentRow = {
  id: string;
  marketKey: string;
  author: string;
  parentId: string | null;
  body: string;
  createdAt: number;
  likes: number;
  holder: boolean;
  holderSide: string | null;
  holderShares: string | null;
  hidden: boolean;
};

export type CallRow = {
  id: string;
  marketKey: string;
  onchainId: number | null;
  author: string;
  outcome: number;
  side: Side;
  entryPrice: number;
  odds: number | null;
  blockNumber: string | null;
  thesis: string;
  createdAt: number;
  verified: boolean;
  hidden: boolean;
  likes: number;
};

export type NonceRow = {
  nonce: string;
  address: string;
  message: string;
  expiresAt: number;
};

export type SessionRow = {
  tokenHash: string;
  address: string;
  expiresAt: number;
};

export type ReportRow = {
  id: string;
  subject: string;
  reporter: string;
  reason: string;
  kind: string;
};

export interface SocialRepo {
  putNonce(row: NonceRow): Promise<void>;
  takeNonce(nonce: string): Promise<NonceRow | null>;
  putSession(row: SessionRow): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRow | null>;
  deleteSession(tokenHash: string): Promise<void>;
  insertComment(row: CommentRow): Promise<void>;
  listComments(marketKey: string): Promise<CommentRow[]>;
  toggleLike(subject: string, author: string): Promise<number>;
  likedSubjects(author: string, subjects: string[]): Promise<Set<string>>;
  report(row: ReportRow): Promise<"ok" | "duplicate">;
  setHidden(kind: "comment" | "call", id: string, hidden: boolean): Promise<boolean>;
  insertCall(row: CallRow): Promise<void>;
  listCalls(marketKey?: string): Promise<CallRow[]>;
  countSince(action: string, address: string, since: number): Promise<number>;
  recordAction(action: string, address: string, at: number): Promise<void>;
}
