import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Building2, ChevronsUpDown, Download, Plus, Search } from "lucide-react";
import { EnquiryDialog } from "@/components/vendor/EnquiryDialog";
import { AddVendorDialog } from "@/components/vendor/AddVendorDialog";
import { EnquiryList } from "@/components/vendor/EnquiryList";
import { ENQUIRY_STATUSES, exportAllEnquiries, fetchEnquiries, fetchVendors } from "@/lib/vendors";

export const Route = createFileRoute("/_app/vendor-enquiries/")({
  head: () => ({
    meta: [
      { title: "Vendor Enquiries — TeamSync" },
      { name: "description", content: "Track vendor enquiries raised against opportunities." },
      { property: "og:title", content: "Vendor Enquiries — TeamSync" },
      { property: "og:description", content: "Track vendor enquiries raised against opportunities." },
    ],
  }),
  component: VendorEnquiriesPage,
});

const ALL = "all";

function VendorEnquiriesPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(ALL);
  const [sharedBy, setSharedBy] = useState(ALL);
  const [vendorSearch, setVendorSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [addVendorOpen, setAddVendorOpen] = useState(false);
  const [tab, setTab] = useState("enquiries");

  const profilesQ = useQuery({
    queryKey: ["profiles-list"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, full_name, email").eq("status", "approved");
      return (data ?? []) as { id: string; full_name: string | null; email: string | null }[];
    },
  });

  const vendorsQ = useQuery({ queryKey: ["vendors"], queryFn: fetchVendors });
  const enquiriesQ = useQuery({ queryKey: ["vendor-enquiries", {}], queryFn: () => fetchEnquiries() });

  const vendorCards = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    const byVendor = new Map<string, { total: number; received: number; pending: number }>();
    for (const e of enquiriesQ.data ?? []) {
      const cur = byVendor.get(e.vendor_id) ?? { total: 0, received: 0, pending: 0 };
      cur.total += 1;
      if (e.status === "Quote received") cur.received += 1;
      if (e.status === "Pending") cur.pending += 1;
      byVendor.set(e.vendor_id, cur);
    }
    return (vendorsQ.data ?? [])
      .filter((v) => !q || v.name.toLowerCase().includes(q))
      .map((v) => ({ ...v, stats: byVendor.get(v.id) ?? { total: 0, received: 0, pending: 0 } }));
  }, [vendorsQ.data, enquiriesQ.data, vendorSearch]);

  const doExport = async () => {
    try {
      const n = await exportAllEnquiries();
      toast.success(`Exported ${n} enquiries`);
    } catch (e: any) {
      toast.error(e.message ?? "Export failed");
    }
  };

  return (
    <div className="mx-auto max-w-7xl p-3 sm:p-5 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Vendor enquiries</h1>
          <p className="text-sm text-muted-foreground">Enquiries raised with vendors against each opportunity.</p>
        </div>
        {/* md:pr-10 keeps the buttons clear of the floating notification bell (top-right, fixed) */}
        <div className="flex gap-2 md:pr-10">
          <Button variant="outline" onClick={doExport}><Download className="h-4 w-4 mr-1.5" /> CSV</Button>
          {tab === "vendors" ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>Actions <ChevronsUpDown className="h-4 w-4 ml-1.5" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setOpen(true)}><Plus className="h-4 w-4 mr-2" /> New enquiry</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setAddVendorOpen(true)}><Building2 className="h-4 w-4 mr-2" /> Add vendor</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" /> New enquiry</Button>
          )}
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-5">
        <TabsList>
          <TabsTrigger value="enquiries">Enquiries</TabsTrigger>
          <TabsTrigger value="vendors">Vendors</TabsTrigger>
        </TabsList>

        <TabsContent value="enquiries">
          <div className="mt-2 flex flex-wrap gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Search CRM, vendor, requirement, make"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {ENQUIRY_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={sharedBy} onValueChange={setSharedBy}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Anyone</SelectItem>
                {(profilesQ.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="mt-4">
            <EnquiryList
              search={search}
              status={status === ALL ? undefined : status}
              sharedBy={sharedBy === ALL ? undefined : sharedBy}
            />
          </div>
        </TabsContent>

        <TabsContent value="vendors">
          <div className="relative mt-2 max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search vendors…" value={vendorSearch} onChange={(e) => setVendorSearch(e.target.value)} />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {vendorCards.map((v) => (
              <Link key={v.id} to="/vendor-enquiries/$vendorId" params={{ vendorId: v.id }}>
                <Card className="p-4 h-full hover:border-primary/50 transition-colors">
                  <div className="font-medium truncate">{v.name}</div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {v.stats.total} {v.stats.total === 1 ? "enquiry" : "enquiries"}
                    {v.stats.total > 0 && ` · ${v.stats.received} received, ${v.stats.pending} pending`}
                  </div>
                </Card>
              </Link>
            ))}
            {vendorCards.length === 0 && (
              <div className="text-sm text-muted-foreground">No vendors yet — add one from Actions → Add vendor.</div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <EnquiryDialog open={open} onOpenChange={setOpen} />
      <AddVendorDialog open={addVendorOpen} onOpenChange={setAddVendorOpen} />
    </div>
  );
}
