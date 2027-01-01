import * as TabsPrimitive from "@ui-sdk/react/tabs";
import { cn } from "cn";
import * as React from "react";

function Tabs({ ...props }: React.ComponentProps<typeof TabsPrimitive.Tabs>) {
  return <TabsPrimitive.Tabs {...props} />;
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.TabsList>) {
  return <TabsPrimitive.TabsList className={cn("flex gap-4 border-b", className)} {...props} />;
}

function TabsTab({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.TabsTab>) {
  return (
    <TabsPrimitive.TabsTab
      className={cn(
        "-mb-px cursor-pointer border-b-2 border-transparent pt-1 pb-2 text-muted-foreground aria-selected:border-primary aria-selected:font-semibold aria-selected:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsPanel({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.TabsPanel>) {
  return <TabsPrimitive.TabsPanel className={cn("flex flex-col gap-3", className)} {...props} />;
}

export { Tabs, TabsList, TabsTab, TabsPanel };
