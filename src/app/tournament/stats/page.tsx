import type { Metadata } from "next";
import { StatsBoard } from "@/components/tournament/StatsBoard";

export const metadata: Metadata = {
  title: "Player stats — Intra Navy Season X",
  description: "Goals, assists, minutes, clean sheets, penalties, cards and shoot-outs for every player.",
};

export default function StatsPage() {
  return <StatsBoard />;
}
