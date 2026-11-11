export interface Config {
  username: string;
  password: string;
}

export interface Position {
  symbol: string;
  name: string;
  shares: number;
  avgCost: number;
  currentPrice: number;
  marketValue: number;
  gainLoss: number;
  gainLossPercent: number;
}

export interface OpenOrder {
  orderId: string;
  symbol: string;
  action: string;
  quantity: number;
  orderType: string;
  price: number;
  status: string;
  date: string;
}

export interface Portfolio {
  portfolioValue: number;
  cashBalance: number;
  buyingPower: number;
  positions: Position[];
  openOrders: OpenOrder[];
}

export interface Quote {
  symbol: string;
  name: string;
  lastPrice: number;
  change: number | null;
  changePercent: number | null;
  bid: number | null;
  ask: number | null;
  volume: number | null;
}

export interface TradeParams {
  symbol: string;
  action: "buy" | "sell" | "short" | "cover";
  quantity: number;
  orderType: "market" | "limit" | "stop";
  limitPrice?: number;
  stopPrice?: number;
  duration?: "day" | "gtc";
}

export interface MutationResult {
  success: boolean;
  message: string;
  orderId?: string;
}

export interface RankingEntry {
  rank: number;
  username: string;
  portfolioValue: number;
  percentGain: number;
}

export interface ContestRankings {
  contestName: string;
  asOf?: string;
  tournamentId: string;
  rankingType: "Overall" | "Weekly" | "Monthly";
  userRank?: number;
  userPercentGain?: number;
  topRankings: RankingEntry[];
  bottomRankings: RankingEntry[];
  totalParticipants: number;
}

export interface Tournament {
  TournamentID: string;
  TournamentName: string;
  IsActive: boolean;
}
export interface SymbolSearchResult {
  symbol: string;
  name: string;
  exchange: string;
  securityType: string;
}

export interface Transaction {
  date: string;
  transactionType: string;
  symbol: string;
  action: string;
  quantity: number;
  price: number;
  amount: number;
}
