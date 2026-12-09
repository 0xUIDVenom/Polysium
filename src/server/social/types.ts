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
  /** sha256 of the pre-session cookie issued with this nonce. */
  bindHash?: string;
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

export type RateRule = { windowMs: number; max: number };

export type CommentQuery = {
  limit: number;
  cursor?: { createdAt: number; id: string } | null;
  holdersOnly?: boolean;
};

export type CommentPage = { comments: CommentRow[]; nextCursor: string | null };

export interface SocialRepo {
  putNonce(row: NonceRow): Promise<void>;
  getNonce(nonce: string): Promise<NonceRow | null>;
  takeNonce(nonce: string): Promise<NonceRow | null>;
  putSession(row: SessionRow): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRow | null>;
  deleteSession(tokenHash: string): Promise<void>;
  insertComment(row: CommentRow): Promise<void>;
  getComment(id: string): Promise<CommentRow | null>;
  listComments(marketKey: string, query: CommentQuery): Promise<CommentPage>;
  toggleLike(subject: string, author: string): Promise<number>;
  likedSubjects(author: string, subjects: string[]): Promise<Set<string>>;
  report(row: ReportRow): Promise<"ok" | "duplicate">;
  setHidden(kind: "comment" | "call", id: string, hidden: boolean): Promise<boolean>;
  insertCall(row: CallRow): Promise<void>;
  /** Every call by this author on the market, including hidden rows. */
  countCallsByAuthor(marketKey: string, author: string): Promise<number>;
  listCalls(marketKey?: string): Promise<CallRow[]>;
  /** Check every window and record the hit in one step. False means limited. */
  tryConsume(action: string, subject: string, rules: RateRule[], at: number): Promise<boolean>;
}
