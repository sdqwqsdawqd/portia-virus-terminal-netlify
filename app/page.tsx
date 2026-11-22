import { PortiaAccessGate } from "@/components/portia-access-gate";

// Owner 2026-11-22 item 1 (26.2-02): the home page draws only the access gate; «О приложении» and the links to the policy are at the bottom of «Настройки».
export default function Home() {
  return <PortiaAccessGate />;
}
