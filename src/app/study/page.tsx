import type { Metadata } from "next";
import StudyApp from "@/components/study/StudyApp";

export const metadata: Metadata = {
  title: "Market City — Decision study",
  description:
    "Research workspace comparing a city interface with conventional tables. Simulated and synthetic data only.",
  robots: { index: false },
};

export default function StudyPage() {
  return <StudyApp />;
}
