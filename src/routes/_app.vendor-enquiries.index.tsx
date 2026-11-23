import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, Plus, Search } from "lucide-react";
import { EnquiryDialog } from "@/components/vendor/EnquiryDialog";
import { EnquiryList } from "@/components/vendor/EnquiryList";
import { ENQUIRY_STATUSES, exportAllEnquiries } from "@/lib/vendors";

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
  const [open, setOpen] = useState(false);

  const profilesQ = useQuery({
    queryKey: ["profiles-list"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, full_name, email").eq("status", "approved");
      return (data ?? []) as { id: string; full_name: string | null; email: string | null }[];
    },
  });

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
          <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" /> New enquiry</Button>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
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

      <EnquiryDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
