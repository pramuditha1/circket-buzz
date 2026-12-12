/**
 * Admin area frame (narrow, phone-first column). Every admin page calls
 * `requireAdminPage(path)` itself: layouts are not re-run on client navigation, and only the
 * page knows its own path for the `?next=` return link.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className="mx-auto w-full max-w-2xl">{children}</div>;
}
