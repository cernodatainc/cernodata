import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        /** Main button of the plan: start, resume, re-run, view results. */
        action: "border border-border bg-action text-white hover:bg-action-hover active:bg-action-active",
        outline: "border border-border-strong bg-surface text-foreground hover:border-foreground/40 hover:bg-hover",
        ghost: "text-foreground hover:bg-hover",
        /** Top bar button; same colours as Plan, Evaluate and Results. */
        toolbar:
          "text-foreground hover:bg-[#f5f6f7] active:bg-[#eff1f2] aria-expanded:bg-[#eff1f2] [&_svg]:size-4",
        subtle: "bg-active text-foreground hover:bg-border",
        danger: "border border-danger-border bg-surface text-danger hover:bg-danger-soft",
        link: "h-auto px-0 text-foreground underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        sm: "h-7 px-2.5 text-[12px]",
        md: "h-8 px-3",
        lg: "h-10 px-4 text-[14px]",
        icon: "size-8",
        "icon-sm": "size-7 [&_svg]:size-3.5",
        toolbar: "h-7 min-w-7 gap-0.5 px-1.5",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  },
);

export interface ButtonProps
  extends React.ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { buttonVariants };
