import type { Metadata } from "next";
import { Dashboard } from "@/components/public/Dashboard";

export const metadata: Metadata = {
  title: "Auction results — Intra Navy Season X",
};

/** The original auction board. The site's home page opens the Match Centre, so it lives here. */
export default function AuctionPage() {
  return <Dashboard />;
}
