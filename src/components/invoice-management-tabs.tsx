import Link from "next/link";

type InvoiceSection = "overview" | "outgoing" | "settings";

const invoiceTabs: { label: string; href: string; section: InvoiceSection }[] = [
  { label: "Overview", href: "/invoice-management", section: "overview" },
  { label: "Invoice Keluar", href: "/documents/invoices", section: "outgoing" },
  { label: "Pengaturan", href: "/invoice-management/settings", section: "settings" },
];

export function InvoiceManagementTabs({ active }: { active: InvoiceSection }) {
  return <nav className="documents-tabs" aria-label="Bagian Invoice">
    {invoiceTabs.map(tab => <Link key={tab.section} href={tab.href} aria-current={tab.section === active ? "page" : undefined}>{tab.label}</Link>)}
  </nav>;
}
