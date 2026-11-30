import { Box, Text } from "ink";
import type { Badge, KeySummary, Session } from "../session.js";

const VALUE_WIDTH = 28;

/**
 * The finish screen: each key answered, its value (a secret only as "set"),
 * where it went, and what is left to do by hand. Uses no hooks, so the pane
 * can also print it with `renderToString` once it has left the full screen.
 */
export function Summary({ session }: { session: Session }) {
  const keys = session.summary();
  const keyWidth = Math.max(3, ...keys.map((k) => k.key.length)) + 2;
  const valueWidth = Math.min(VALUE_WIDTH, Math.max(5, ...keys.map((k) => shownValue(k).length))) + 2;

  return (
    <Box flexDirection="column">
      {session.status === "bailed" ? (
        <Text bold color="yellow">
          Bailed out.
        </Text>
      ) : (
        <Text bold color="green">
          ✓ {session.finishText || "All done"}
        </Text>
      )}
      {keys.length === 0 ? (
        <Text dimColor>No values were saved.</Text>
      ) : (
        <Box flexDirection="column" marginTop={1}>
          <Box>
            <Box width={keyWidth}>
              <Text dimColor>KEY</Text>
            </Box>
            <Box width={valueWidth}>
              <Text dimColor>VALUE</Text>
            </Box>
            <Text dimColor>WRITTEN TO</Text>
          </Box>
          {keys.map((k) => (
            <Box key={k.key}>
              <Box width={keyWidth}>
                <Text bold>{k.key}</Text>
              </Box>
              <Box width={valueWidth}>
                <Text wrap="truncate-end" dimColor={k.secret || k.value === undefined}>
                  {shownValue(k)}
                </Text>
              </Box>
              <Badges badges={k.badges} />
            </Box>
          ))}
        </Box>
      )}
      {session.todo.length > 0 && (
        <Box flexDirection="column" marginTop={1}>
          <Text color="yellow">Still to do by hand:</Text>
          {session.todo.map((line, i) => (
            <Text key={i} color="yellow">
              {"  "}- {line}
            </Text>
          ))}
        </Box>
      )}
    </Box>
  );
}

function shownValue(k: KeySummary): string {
  if (k.secret) return "set (secret)";
  if (k.value === undefined) return "kept as is";
  return k.value;
}

/** Destination badges: `.env ✓`, `gh secret ✗`, `.env kept`. */
export function Badges({ badges }: { badges: Badge[] }) {
  if (badges.length === 0) return <Text dimColor>nowhere</Text>;
  return (
    <Text wrap="truncate-end">
      {badges.map((b, i) => (
        <Text key={i}>
          {i > 0 && "  "}
          <BadgeView badge={b} />
        </Text>
      ))}
    </Text>
  );
}

function BadgeView({ badge }: { badge: Badge }) {
  switch (badge.state) {
    case "ok":
      return (
        <Text>
          {badge.label} <Text color="green">✓</Text>
        </Text>
      );
    case "kept":
      return (
        <Text>
          {badge.label} <Text dimColor>kept</Text>
        </Text>
      );
    case "failed":
      return (
        <Text color="red">
          {badge.label} ✗
        </Text>
      );
    case "pending":
      return <Text dimColor>{badge.label} …</Text>;
  }
}
