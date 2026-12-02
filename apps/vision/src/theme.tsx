import { Feather } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";

export const C = {
  bg: "#0b1020",
  panel: "#121a2e",
  panel2: "#0f1628",
  line: "#1f2a44",
  ink: "#e5e9f2",
  muted: "#94a3b8",
  brand: "#3b82f6",
  brandInk: "#ffffff",
  ok: "#22c55e",
  bad: "#ef4444",
  warn: "#f59e0b",
};

type IconName = ComponentProps<typeof Feather>["name"];

export function Btn({
  label,
  icon,
  onPress,
  variant = "default",
  disabled,
  busy,
  style,
  compact,
}: {
  label: string;
  icon?: IconName;
  onPress?: () => void;
  variant?: "default" | "primary" | "danger" | "ghost";
  disabled?: boolean;
  busy?: boolean;
  style?: ViewStyle;
  compact?: boolean;
}) {
  const bg =
    variant === "primary"
      ? C.brand
      : variant === "danger"
        ? C.bad
        : variant === "ghost"
          ? "transparent"
          : C.panel2;
  const fg = variant === "primary" || variant === "danger" ? "#fff" : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.btn,
        compact && s.btnCompact,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 },
        variant === "default" && { borderWidth: 1, borderColor: C.line },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} size="small" />
      ) : icon ? (
        <Feather name={icon} size={compact ? 15 : 18} color={fg} />
      ) : null}
      <Text style={[s.btnText, { color: fg }, compact && { fontSize: 13 }]}>{label}</Text>
    </Pressable>
  );
}

export function Plate({ text, big }: { text: string; big?: boolean }) {
  return (
    <View style={[s.plate, big && s.plateBig]}>
      <View style={s.plateBand} />
      <Text style={[s.plateText, big && s.plateTextBig]}>{text}</Text>
    </View>
  );
}

export function Card({
  title,
  right,
  children,
  style,
}: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View style={[s.card, style]}>
      {title ? (
        <View style={s.cardHead}>
          <Text style={s.cardTitle}>{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Pill({
  label,
  color = C.muted,
  icon,
}: {
  label: string;
  color?: string;
  icon?: IconName;
}) {
  return (
    <View style={[s.pill, { borderColor: color }]}>
      {icon ? (
        <Feather name={icon} size={12} color={color} />
      ) : (
        <View style={[s.dot, { backgroundColor: color }]} />
      )}
      <Text style={[s.pillText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    minHeight: 46,
  },
  btnCompact: { paddingVertical: 8, paddingHorizontal: 10, minHeight: 36, borderRadius: 10 },
  btnText: { fontSize: 15, fontWeight: "700" },
  plate: {
    flexDirection: "row",
    borderWidth: 2,
    borderColor: "#111827",
    backgroundColor: "#fff",
    borderRadius: 6,
    overflow: "hidden",
    alignSelf: "flex-start",
  },
  plateBig: { borderWidth: 3, borderRadius: 8 },
  plateBand: { width: 10, backgroundColor: "#1e40af" },
  plateText: {
    color: "#111827",
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: 2,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontFamily: "monospace",
  },
  plateTextBig: { fontSize: 30, paddingHorizontal: 14, paddingVertical: 6 },
  card: {
    backgroundColor: C.panel,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 14,
  },
  cardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  cardTitle: { color: C.ink, fontWeight: "700", fontSize: 15 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    backgroundColor: "rgba(0,0,0,0.45)",
    maxWidth: 220,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12, fontWeight: "700" },
});
