import type { Metadata } from "next";
import Sala from "@/components/Sala";

export const metadata: Metadata = { title: "Sala de situación · Atlas PBA", robots: { index: false, follow: false } };

export default function Page() {
  return <Sala />;
}
