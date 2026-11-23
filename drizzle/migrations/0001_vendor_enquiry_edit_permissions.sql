-- Only the creator, the person who shared the enquiry, or a VP/admin may edit or delete it.
-- Previously any approved user could edit or delete any enquiry.
DROP POLICY IF EXISTS "approved users update enquiries" ON public.vendor_enquiries;
DROP POLICY IF EXISTS "approved users delete enquiries" ON public.vendor_enquiries;

CREATE POLICY "owners or managers update enquiries" ON public.vendor_enquiries
  FOR UPDATE TO authenticated
  USING (
    app_private.is_approved(auth.uid()) AND (
      created_by = auth.uid() OR shared_by = auth.uid()
      OR app_private.has_role(auth.uid(), 'admin'::public.app_role)
      OR app_private.has_role(auth.uid(), 'vp'::public.app_role)
    )
  )
  WITH CHECK (app_private.is_approved(auth.uid()));

CREATE POLICY "owners or managers delete enquiries" ON public.vendor_enquiries
  FOR DELETE TO authenticated
  USING (
    app_private.is_approved(auth.uid()) AND (
      created_by = auth.uid() OR shared_by = auth.uid()
      OR app_private.has_role(auth.uid(), 'admin'::public.app_role)
      OR app_private.has_role(auth.uid(), 'vp'::public.app_role)
    )
  );

-- Vendors are kept for reuse: nobody deletes them from the app.
-- Also stops a vendor delete from cascading away other users' enquiries.
DROP POLICY IF EXISTS "approved users delete vendors" ON public.vendors;

-- Only a VP or admin may change who created an enquiry or which opportunity it belongs to.
CREATE OR REPLACE FUNCTION public.guard_vendor_enquiry_owner_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_private
AS $$
BEGIN
  IF app_private.has_role(auth.uid(), 'admin'::public.app_role)
     OR app_private.has_role(auth.uid(), 'vp'::public.app_role) THEN
    RETURN NEW;
  END IF;

  IF NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id THEN
    RAISE EXCEPTION 'Only VP or Admin can change who created an enquiry or its opportunity';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_vendor_enquiry_owner_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_vendor_enquiry_owner_fields ON public.vendor_enquiries;
CREATE TRIGGER trg_guard_vendor_enquiry_owner_fields
BEFORE UPDATE ON public.vendor_enquiries
FOR EACH ROW EXECUTE FUNCTION public.guard_vendor_enquiry_owner_fields();