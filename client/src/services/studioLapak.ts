import api from "./api";

export type LapakStatus = "NONE" | "ACTIVE" | "GRACE" | "EXPIRED";

export interface LapakRental {
  id: string;
  method: "NODE" | "WALLET" | "VA" | "MANUAL" | "DC_WALLET";
  months: number;
  amount: number;
  nodesSpent: number;
  nodesGranted: number;
  escrowReleased: number;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
}

export interface MyLapak {
  status: LapakStatus;
  activeUntil: string | null;
  graceUntil: string | null;
  usable: boolean;
  quotaMb: number;
  quotaMbPerLapak: number;
  price: number;
  nodesPerMonth: number;
  graceDays: number;
  maxMonths: number;
  reserveNodes: number;
  walletBalance: number;
  escrowPerNode: number;
  openOrder: null | { id: string; method: string; status: string; amount: number; studioMonths: number | null };
  history: LapakRental[];
}

export const lapakApi = {
  mine: () => api.get("/studio/lapak"),
  payNodes: (months: number) => api.post("/studio/lapak/nodes", { months }),
  payWallet: (months: number) => api.post("/studio/lapak/wallet", { months }),
};
