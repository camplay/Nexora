"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

export function ComponentDemos() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Modals, notifications, controls</CardTitle>
        <CardDescription>Destructive confirmations name the thing being removed.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open modal</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete “Spring aeration” page?</DialogTitle>
                <DialogDescription>
                  The page and its SEO settings are removed from the draft. The live site changes only when you publish.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Keep page</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="destructive">Delete page</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Button variant="outline" onClick={() => toast.success("Changes saved", { description: "Your draft is up to date." })}>
            Show notification
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2">
            <Switch id="ds-switch" defaultChecked />
            <Label htmlFor="ds-switch">Appointment reminders</Label>
          </div>
          <Select defaultValue="24h">
            <SelectTrigger aria-label="Reminder timing" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="2h">2 hours before</SelectItem>
              <SelectItem value="24h">24 hours before</SelectItem>
              <SelectItem value="48h">48 hours before</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  );
}
