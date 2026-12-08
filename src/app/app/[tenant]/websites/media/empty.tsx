import { ImageIcon } from "lucide-react";

export function EmptyStateClient() {
  return (
    <div className="grid place-items-center gap-2 rounded-lg border border-dashed p-10 text-center">
      <ImageIcon className="size-6 text-muted-foreground" aria-hidden />
      <p className="font-medium">No images yet</p>
      <p className="text-label text-muted-foreground">Upload photos of your work, your team or your logo. You can also upload straight from any image box in the page editor.</p>
    </div>
  );
}
