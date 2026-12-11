/**
 * Add vendor dialog: choose "Add manually" or "Add via card", then review the vendor form and save.
 * An existing company name adds the person as a contact to that vendor instead of creating a duplicate.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { IdCard, Keyboard, Loader2, Upload, X } from "lucide-react";
import { fetchVendors } from "@/lib/vendors";
import type { CardFields } from "@/lib/card-parse";

type Step = "choose" | "card" | "form";

const EMPTY: CardFields = { company: "", person: "", role: "", phone: "", email: "", website: "", address: "" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_CARD_IMAGES = 2;

/** Dialog that adds a vendor (or a contact to an existing vendor), typed in or read from a visiting card. */
export function AddVendorDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const vendorsQ = useQuery({ queryKey: ["vendors"], queryFn: fetchVendors, enabled: open });

  const [step, setStep] = useState<Step>("choose");
  const [form, setForm] = useState<CardFields>(EMPTY);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Start fresh each time the dialog opens; card photos are dropped when it closes.
  useEffect(() => {
    if (!open) return;
    setStep("choose");
    setForm(EMPTY);
    setNote("");
    setFiles([]);
  }, [open]);

  // Object URLs for the thumbnails exist only in this tab and are released when the photos change.
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const existing = (vendorsQ.data ?? []).find(
    (v) => v.name.trim().toLowerCase() === form.company.trim().toLowerCase() && form.company.trim() !== "",
  );

  /** Adds picked photos, keeping at most two (front and back of one card). */
  const pickFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = [...files, ...Array.from(list).filter((f) => f.type.startsWith("image/"))];
    if (picked.length > MAX_CARD_IMAGES) toast.info("Only the front and back are needed: the first 2 photos are used.");
    setFiles(picked.slice(0, MAX_CARD_IMAGES));
  };

  /** Reads the card photos in the browser and opens the form pre-filled; the photos are discarded afterwards. */
  const readCard = async () => {
    setReading(true);
    try {
      const { readCardImages } = await import("@/lib/card-ocr");
      const found = await readCardImages(files);
      const anything = Object.values(found).some(Boolean);
      setForm(found);
      setNote(
        anything
          ? "Read from the card. Check every field before saving."
          : "Couldn't read the card. Enter the details below.",
      );
    } catch (e: unknown) {
      setForm(EMPTY);
      const message = e instanceof Error ? e.message : "Couldn't read the card.";
      setNote(`${message} Enter the details below.`);
    } finally {
      setFiles([]);
      setReading(false);
      setStep("form");
    }
  };

  const set = (k: keyof CardFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  const handleOpenChange = (value: boolean) => {
    if (reading) return;
    if (!value) setFiles([]);
    onOpenChange(value);
  };

  /** Saves the vendor (or reuses the existing one), its contact, and website/address as custom fields. */
  const save = async () => {
    const f = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])) as CardFields;
    if (!f.company) return toast.error("Enter the company name");
    if ((f.phone || f.email || f.role) && !f.person) return toast.error("Enter the contact person's name");
    if (f.email && !EMAIL.test(f.email)) return toast.error("Check the email address");
    if (!user) return toast.error("Your session has expired. Please sign in again.");

    setSaving(true);
    try {
      let vendorId = existing?.id;
      // Not transactional: if a later step fails, the steps before it stay saved.
      if (!vendorId) {
        const { data, error } = await supabase
          .from("vendors")
          .insert({ name: f.company, created_by: user.id })
          .select("id")
          .single();
        if (error) throw error;
        vendorId = data.id;
      }

      if (!vendorId) throw new Error("Could not identify the vendor to update");

      if (f.person) {
        // The first contact of a vendor becomes its primary contact.
        const { count } = await supabase
          .from("vendor_contacts")
          .select("id", { count: "exact", head: true })
          .eq("vendor_id", vendorId);
        const { error } = await supabase.from("vendor_contacts").insert({
          vendor_id: vendorId,
          name: f.person,
          role: f.role || null,
          phone: f.phone || null,
          email: f.email || null,
          is_primary: !count,
        });
        if (error) throw error;
      }

      // Website and address go into custom fields, without overwriting ones the vendor already has.
      const extra = [
        { key: "Website", value: f.website },
        { key: "Address", value: f.address },
      ].filter((x) => x.value);
      if (extra.length) {
        const { data: have } = await supabase.from("vendor_custom_fields").select("field_key").eq("vendor_id", vendorId);
        const taken = new Set((have ?? []).map((r) => r.field_key.trim().toLowerCase()));
        const rows = extra
          .filter((x) => !taken.has(x.key.toLowerCase()))
          .map((x) => ({ vendor_id: vendorId, field_key: x.key, field_value: x.value }));
        if (rows.length) {
          const { error } = await supabase.from("vendor_custom_fields").insert(rows);
          if (error) throw error;
        }
      }

      toast.success(existing ? `Contact added to ${existing.name}` : `Vendor ${f.company} added`);
      qc.invalidateQueries({ queryKey: ["vendors"] });
      qc.invalidateQueries({ queryKey: ["vendor-contacts"] });
      qc.invalidateQueries({ queryKey: ["vendor-fields", vendorId] });
      onOpenChange(false);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not save the vendor");
    } finally {
      setSaving(false);
    }
  };

  // Closing is blocked while a card is being read, so the reader is never left running unseen.
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        {step === "choose" && (
          <>
            <DialogHeader>
              <DialogTitle>Add vendor</DialogTitle>
              <DialogDescription>Type the details in, or read them from a visiting card.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("form")}
                className="h-auto rounded-lg p-4 text-left whitespace-normal hover:border-primary/60 hover:bg-muted/40"
              >
                <span className="flex flex-col items-start">
                  <Keyboard className="h-5 w-5 text-primary" />
                  <span className="mt-2 font-medium">Add manually</span>
                  <span className="text-xs text-muted-foreground">Type the vendor and contact details.</span>
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("card")}
                className="h-auto rounded-lg p-4 text-left whitespace-normal hover:border-primary/60 hover:bg-muted/40"
              >
                <span className="flex flex-col items-start">
                  <IdCard className="h-5 w-5 text-primary" />
                  <span className="mt-2 font-medium">Add via card</span>
                  <span className="text-xs text-muted-foreground">Upload a photo of the visiting card.</span>
                </span>
              </Button>
            </div>
          </>
        )}

        {step === "card" && (
          <>
            <DialogHeader>
              <DialogTitle>Add via card</DialogTitle>
              <DialogDescription>
                Add a photo of the front, and the back if it has details. The photos are read in your browser and never
                saved.
              </DialogDescription>
            </DialogHeader>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap gap-3">
              {previews.map((src, i) => (
                <div key={src} className="relative">
                  <img src={src} alt={i === 0 ? "Card front" : "Card back"} className="h-24 w-40 rounded-md border object-cover" />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Remove photo"
                    disabled={reading}
                    onClick={() => setFiles(files.filter((_, j) => j !== i))}
                    className="absolute -right-2 -top-2 h-7 w-7 rounded-full bg-background p-0.5"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
              {files.length < MAX_CARD_IMAGES && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={reading}
                  onClick={() => fileInput.current?.click()}
                  className="flex h-24 w-40 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground hover:border-primary/60"
                >
                  <Upload className="h-4 w-4" />
                  {files.length === 0 ? "Add card photo" : "Add back side"}
                </Button>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={reading} onClick={() => setStep("choose")}>
                Back
              </Button>
              <Button disabled={!files.length || reading} onClick={readCard}>
                {reading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Reading card…
                  </>
                ) : (
                  "Read card"
                )}
              </Button>
            </DialogFooter>
          </>
        )}

        {step === "form" && (
          <>
            <DialogHeader>
              <DialogTitle>New vendor</DialogTitle>
              <DialogDescription>{note || "Enter the vendor and its contact person."}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="av-company">Company name</Label>
                <Input id="av-company" value={form.company} onChange={set("company")} placeholder="Rittal India" />
                {existing && (
                  <p className="text-xs text-muted-foreground">
                    {existing.name} already exists. Saving adds this person as a contact to it.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="av-person">Contact person</Label>
                <Input id="av-person" value={form.person} onChange={set("person")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="av-role">Designation</Label>
                <Input id="av-role" value={form.role} onChange={set("role")} placeholder="Sales Manager" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="av-phone">Phone</Label>
                <Input id="av-phone" value={form.phone} onChange={set("phone")} placeholder="+971 50 123 4567" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="av-email">Email</Label>
                <Input id="av-email" type="email" value={form.email} onChange={set("email")} placeholder="name@company.com" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="av-website">Website</Label>
                <Input id="av-website" value={form.website} onChange={set("website")} placeholder="www.company.com" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="av-address">Address</Label>
                <Textarea id="av-address" rows={2} value={form.address} onChange={set("address")} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : existing ? "Add contact" : "Add vendor"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}