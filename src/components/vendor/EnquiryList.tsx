import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUpRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EnquiryDialog } from "@/components/vendor/EnquiryDialog";
import {
  ENQUIRY_STATUSES,
  EnquiryStatus,
  VendorEnquiry,
  canViewOpportunity,
  fetchEnquiries,
  fetchOpportunityRefs,
  fetchVendorContacts,
  fetchVendors,
  fmtDate,
  logEnquiryActivity,
} from "@/lib/vendors";

interface Props {
  vendorId?: string;
  opportunityId?: string;
  /** Hide the CRM column when the list already sits inside an opportunity. */
  showCrm?: boolean;
  /** Optional filters, applied in the browser. */
  search?: string;
  status?: string;
  sharedBy?: string;
}

const STATUS_STYLE: Record<EnquiryStatus, string> = {
  Pending: "bg-muted text-muted-foreground border-border",
  "Quote requested": "bg-primary/10 text-primary border-primary/30",
  "Quote received": "bg-success/10 text-success border-success/30",
  "On hold": "bg-warning/15 text-foreground border-warning/40",
  Regret: "bg-destructive/10 text-destructive border-destructive/30",
};

export function EnquiryList({ vendorId, opportunityId, showCrm = true, search = "", status, sharedBy }: Props) {
  const { user, isAdmin, isVp } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [denied, setDenied] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Kept after closing so the dialog doesn't flip to "new enquiry" during its close animation.
  const [editing, setEditing] = useState<VendorEnquiry | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const enquiriesQ = useQuery({
    queryKey: ["vendor-enquiries", { vendorId, opportunityId }],
    queryFn: () => fetchEnquiries({ vendorId, opportunityId }),
  });
  const oppsQ = useQuery({ queryKey: ["opp-refs"], queryFn: fetchOpportunityRefs });
  const vendorsQ = useQuery({ queryKey: ["vendors"], queryFn: fetchVendors });
  const contactsQ = useQuery({ queryKey: ["vendor-contacts", vendorId ?? "all"], queryFn: () => fetchVendorContacts(vendorId) });
  const profilesQ = useQuery({
    queryKey: ["profiles-list"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, full_name, email").eq("status", "approved");
      return (data ?? []) as { id: string; full_name: string | null; email: string | null }[];
    },
  });

  const oppById = new Map((oppsQ.data ?? []).map((o) => [o.id, o]));
  const vendorById = new Map((vendorsQ.data ?? []).map((v) => [v.id, v]));
  const contactById = new Map((contactsQ.data ?? []).map((c) => [c.id, c]));
  const profileName = (id: string | null) => {
    const p = id ? (profilesQ.data ?? []).find((pp) => pp.id === id) : undefined;
    return p?.full_name || p?.email || "—";
  };
  // Mirrors the database rule: the creator, the person who shared it, or a VP/admin.
  const canEdit = (e: VendorEnquiry) =>
    isAdmin || isVp || e.created_by === user?.id || e.shared_by === user?.id;

  const openOpportunity = async (oppId: string) => {
    const ok = await canViewOpportunity(oppId);
    if (!ok) {
      setDenied(true);
      return;
    }
    navigate({ to: "/opportunities/$id", params: { id: oppId } });
  };

  const changeStatus = async (enqId: string, oppId: string, next: EnquiryStatus, prev: EnquiryStatus) => {
    const { error } = await supabase.from("vendor_enquiries").update({ status: next }).eq("id", enqId);
    if (error) return toast.error(error.message);
    await logEnquiryActivity(oppId, user!.id, "vendor_enquiry_status_change", `Vendor enquiry status: ${prev} → ${next}`);
    qc.invalidateQueries({ queryKey: ["vendor-enquiries"] });
    qc.invalidateQueries({ queryKey: ["opp-activity", oppId] });
  };

  const q = search.trim().toLowerCase();
  const rows = (enquiriesQ.data ?? [])
    .filter((e) => !status || e.status === status)
    .filter((e) => !sharedBy || e.shared_by === sharedBy)
    .filter((e) => {
      if (!q) return true;
      const hay = [oppById.get(e.opportunity_id)?.crm_number, vendorById.get(e.vendor_id)?.name, e.requirement, e.make];
      return hay.some((s) => s?.toLowerCase().includes(q));
    })
    // Same CRM: oldest-added first, so an enquiry keeps its # when newer ones are logged.
    .sort(
      (a, b) =>
        (oppById.get(a.opportunity_id)?.crm_number ?? "").localeCompare(oppById.get(b.opportunity_id)?.crm_number ?? "", undefined, { numeric: true }) ||
        a.created_at.localeCompare(b.created_at),
    );
  const selected = rows.find((e) => e.id === selectedId) ?? (enquiriesQ.data ?? []).find((e) => e.id === selectedId);

  const statusSelect = (e: VendorEnquiry, className?: string) => (
    <Select
      value={e.status}
      disabled={!canEdit(e)}
      onValueChange={(v) => changeStatus(e.id, e.opportunity_id, v as EnquiryStatus, e.status)}
    >
      <SelectTrigger
        onClick={(ev) => ev.stopPropagation()}
        className={cn("h-7 w-auto gap-1.5 rounded-md border px-2 text-xs font-medium", STATUS_STYLE[e.status], className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ENQUIRY_STATUSES.map((s) => (
          <SelectItem key={s} value={s}>{s}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const th = "px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
  const td = "px-4 py-2.5 align-middle";

  return (
    <>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 border-b">
            <tr>
              <th className={cn(th, "w-12")}>#</th>
              {showCrm && <th className={th}>CRM ↑</th>}
              <th className={th}>Supplier</th>
              <th className={th}>Requirement</th>
              <th className={th}>Make</th>
              <th className={th}>Status</th>
              <th className={th}>Date of enquiry</th>
              <th className={th}>Shared by</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e, i) => (
              <tr
                key={e.id}
                onClick={() => setSelectedId(e.id)}
                className={cn("border-b last:border-0 cursor-pointer hover:bg-muted/40", selectedId === e.id && "bg-accent/10")}
              >
                <td className={cn(td, "text-muted-foreground tabular-nums")}>{i + 1}</td>
                {showCrm && (
                  <td className={cn(td, "font-mono text-xs whitespace-nowrap")}>{oppById.get(e.opportunity_id)?.crm_number ?? "—"}</td>
                )}
                <td className={cn(td, "font-semibold")}>{vendorById.get(e.vendor_id)?.name ?? "—"}</td>
                <td className={td}>{e.requirement || <span className="text-muted-foreground">—</span>}</td>
                <td className={cn(td, "text-muted-foreground")}>{e.make || "—"}</td>
                <td className={td}>{statusSelect(e)}</td>
                <td className={cn(td, "whitespace-nowrap tabular-nums text-muted-foreground")}>{fmtDate(e.enquiry_date)}</td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{profileName(e.shared_by)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={showCrm ? 8 : 7} className="px-4 py-10 text-center text-sm text-muted-foreground">
                  {enquiriesQ.isLoading ? "Loading…" : "No enquiries yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelectedId(null)}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          {selected && (() => {
            const opp = oppById.get(selected.opportunity_id);
            const vendor = vendorById.get(selected.vendor_id);
            const c = selected.contact_id ? contactById.get(selected.contact_id) : undefined;
            const row = (label: string, value: string) => (
              <div className="flex justify-between gap-4 py-1 text-sm">
                <span className="text-muted-foreground">{label}</span>
                <span className="text-right">{value}</span>
              </div>
            );
            const section = "border-b px-6 py-4";
            const heading = "mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
            return (
              <>
                <SheetHeader className={cn(section, "space-y-2 text-left")}>
                  <button
                    type="button"
                    onClick={() => openOpportunity(selected.opportunity_id)}
                    className="inline-flex w-fit items-center gap-1 font-mono text-xs text-primary underline underline-offset-2"
                  >
                    {opp?.crm_number ?? "Opportunity"} <ArrowUpRight className="h-3 w-3" />
                  </button>
                  {opp && (
                    <SheetDescription className="text-xs">{opp.customer_name} · {opp.project_name}</SheetDescription>
                  )}
                  <SheetTitle className="text-xl">{selected.requirement || "Vendor enquiry"}</SheetTitle>
                  <div className="flex items-center gap-2">
                    {statusSelect(selected)}
                    <span className="text-xs text-muted-foreground">Status changes are logged on the opportunity</span>
                  </div>
                </SheetHeader>

                <div className="flex-1 overflow-y-auto">
                  <div className={section}>
                    <div className={heading}>Enquiry</div>
                    {row("Make", selected.make || "—")}
                    {row("Date of enquiry", fmtDate(selected.enquiry_date))}
                    {row("Last contact", selected.last_contact_date ? fmtDate(selected.last_contact_date) : "—")}
                    {row("Shared by", profileName(selected.shared_by))}
                  </div>

                  <div className={section}>
                    <div className="mb-2 flex items-center justify-between">
                      <div className={cn(heading, "mb-0")}>Supplier</div>
                      <Link
                        to="/vendor-enquiries/$vendorId"
                        params={{ vendorId: selected.vendor_id }}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Vendor page →
                      </Link>
                    </div>
                    <div className="rounded-md border p-3">
                      <div className="font-semibold">{vendor?.name ?? "—"}</div>
                      {c ? (
                        <>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {[c.name, c.phone].filter(Boolean).join(" · ")}
                          </div>
                          {c.email && <div className="text-xs text-primary">{c.email}</div>}
                        </>
                      ) : (
                        <div className="mt-1 text-xs text-muted-foreground">No contact recorded</div>
                      )}
                    </div>
                  </div>

                  <div className={cn(section, "border-b-0")}>
                    <div className={heading}>Close-out</div>
                    {row("Item added in ERP", selected.item_added_erp ? "Yes" : "No")}
                    {row("Supplier quotation added", selected.supplier_quotation_added ? "Yes" : "No")}
                    <div className="pt-1 text-sm text-muted-foreground">Consyst final response</div>
                    <div className="mt-1.5 whitespace-pre-wrap rounded-md bg-muted px-3 py-2 text-sm">
                      {selected.consyst_final_response || "—"}
                    </div>
                  </div>
                </div>

                {canEdit(selected) && (
                  <SheetFooter className="border-t px-6 py-4 sm:justify-start">
                    <Button onClick={() => { setEditing(selected); setEditOpen(true); }}>Edit enquiry</Button>
                  </SheetFooter>
                )}
              </>
            );
          })()}
        </SheetContent>
      </Sheet>

      <EnquiryDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        enquiry={editing ?? undefined}
        onDeleted={() => setSelectedId(null)}
      />

      <Dialog open={denied} onOpenChange={setDenied}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Access restricted</DialogTitle>
            <DialogDescription>You don't have access to this opportunity.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </>
  );
}
