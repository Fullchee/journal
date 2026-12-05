import { cva, type VariantProps } from "class-variance-authority";
import { Platform, Pressable, View } from "react-native";

import { TextClassContext } from "./text";
import { cn } from "@/ui/lib/utils";

const buttonVariants = cva(
  cn(
    "group min-h-12 shrink-0 flex-row items-center justify-center gap-2 rounded-button",
    Platform.select({
      web: "focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-2 focus-visible:ring-offset-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive whitespace-nowrap outline-none transition-all disabled:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    }),
  ),
  {
    variants: {
      variant: {
        default: cn(
          "bg-primary active:bg-primary/85",
          Platform.select({ web: "hover:bg-primary/85" }),
        ),
        destructive: cn(
          "bg-destructive/10 active:bg-destructive/20",
          Platform.select({
            web: "hover:bg-destructive/20 focus-visible:ring-destructive",
          }),
        ),
        outline: cn(
          "border-input bg-card active:bg-accent border",
          Platform.select({
            web: "hover:bg-accent",
          }),
        ),
        secondary: cn(
          "bg-secondary active:bg-secondary/80",
          Platform.select({ web: "hover:bg-secondary/80" }),
        ),
        ghost: cn(
          "active:bg-accent dark:active:bg-accent/50",
          Platform.select({ web: "hover:bg-accent dark:hover:bg-accent/50" }),
        ),
        link: "",
      },
      size: {
        default: cn("h-12 px-4 py-2", Platform.select({ web: "has-[>svg]:px-3" })),
        sm: cn("h-12 gap-1.5 px-3", Platform.select({ web: "has-[>svg]:px-2.5" })),
        lg: cn("h-14 px-6", Platform.select({ web: "has-[>svg]:px-4" })),
        icon: "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

const buttonTextVariants = cva(
  cn(
    "text-foreground font-label text-label tracking-wide",
    Platform.select({ web: "pointer-events-none transition-colors" }),
  ),
  {
    variants: {
      variant: {
        default: "text-primary-foreground",
        destructive: "text-destructive",
        outline: cn(
          "group-active:text-accent-foreground",
          Platform.select({ web: "group-hover:text-accent-foreground" }),
        ),
        secondary: "text-secondary-foreground",
        ghost: "group-active:text-accent-foreground",
        link: cn(
          "text-primary group-active:underline",
          Platform.select({ web: "underline-offset-4 hover:underline group-hover:underline" }),
        ),
      },
      size: {
        default: "",
        sm: "",
        lg: "",
        icon: "",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type ButtonProps = Omit<React.ComponentProps<typeof Pressable>, "children"> &
  React.RefAttributes<typeof Pressable> &
  VariantProps<typeof buttonVariants> & { children?: React.ReactNode };

type ButtonVariant = NonNullable<ButtonProps["variant"]>;

type HairlineTone = "filled" | "outline";

const HAIRLINE_COLOR: Record<HairlineTone, string> = {
  filled: "border-primary-foreground/45",
  outline: "border-border",
};

// A folio button is pressed into the paper: a hairline 2px inside its edge, since Android has no inset shadow.
const HAIRLINE_TONE: Partial<Record<ButtonVariant, HairlineTone>> = {
  default: "filled",
  outline: "outline",
};

/** The hairline 2px inside a pressed-in control's edge: paper on a leaf-green fill, sepia at rest. */
function InnerHairline({ tone }: { tone: HairlineTone }) {
  return (
    <View
      aria-hidden
      pointerEvents="none"
      className={cn("absolute inset-0.5 rounded-xs border", HAIRLINE_COLOR[tone])}
    />
  );
}

function Button({ className, variant, size, children, ...props }: ButtonProps) {
  const hairline = HAIRLINE_TONE[variant ?? "default"];

  return (
    // eslint-disable-next-line eslint-react/no-unstable-context-value -- a class string compares by value, so consumers never re-render for it
    <TextClassContext value={buttonTextVariants({ variant, size })}>
      <Pressable
        className={cn(
          props.disabled === true && "opacity-50",
          buttonVariants({ variant, size }),
          className,
        )}
        role="button"
        {...props}
      >
        {hairline !== undefined && <InnerHairline tone={hairline} />}
        {children}
      </Pressable>
    </TextClassContext>
  );
}

export { Button, InnerHairline, buttonTextVariants, buttonVariants };

export type { ButtonProps };
