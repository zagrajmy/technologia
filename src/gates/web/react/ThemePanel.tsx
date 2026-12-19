import { THEME_COLOURS, THEME_PRESETS, type ThemeColour, type ThemePreset } from "../../../pacts";
import { useServices, useWorkspace } from "./services";

const PRESET_NAMES: Record<ThemePreset, string> = {
  device: "Device",
  paper: "Paper",
  night: "Night",
  parchment: "Parchment",
  contrast: "High contrast",
};

const COLOUR_NAMES: Record<ThemeColour, string> = {
  background: "Canvas background",
  node: "Node fill",
  text: "Node text",
  link: "Links",
  ink: "Next steps and board headings",
  selected: "Selected node",
  requires: "Required nodes",
  unlocks: "Unlocked nodes",
};

/** The theme of the open library: a pre-made theme, its replaced colours and the grid. */
export function ThemePanel() {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { theme } = library;
  const { colours, lowContrast } = service.palette();

  return (
    <div className="panel">
      <h2>Theme of this library</h2>
      <p>Everyone who shares the library sees the same canvas.</p>
      <fieldset className="chips">
        <legend className="visually-hidden">Pre-made theme</legend>
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="chip theme-chip"
            aria-pressed={theme.preset === preset}
            onClick={() => service.setThemePreset(preset)}
          >
            {PRESET_NAMES[preset]}
          </button>
        ))}
      </fieldset>
      {colours ? (
        <ul className="theme-colours">
          {THEME_COLOURS.map((colour) => (
            <li key={colour}>
              <label>
                <input
                  type="color"
                  value={colours[colour]}
                  onChange={(event) => service.setThemeColour(colour, event.target.value)}
                />
                {COLOUR_NAMES[colour]}
              </label>
              {theme[colour] !== undefined && (
                <button
                  type="button"
                  className="ghost"
                  aria-label={`Take back the colour of ${PRESET_NAMES[theme.preset]}: ${COLOUR_NAMES[colour]}`}
                  onClick={() => service.setThemeColour(colour, null)}
                >
                  Reset
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          Device follows the light or dark setting of each device. Choose another theme to change
          its colours.
        </p>
      )}
      {lowContrast.map(([over, under]) => (
        <output key={over} className="danger">
          Hard to see: {COLOUR_NAMES[over]} on {COLOUR_NAMES[under]}.
        </output>
      ))}
      <label className="theme-grid">
        <input
          type="checkbox"
          checked={theme.grid}
          onChange={(event) => service.setGrid(event.target.checked)}
        />
        Grid on the canvas
      </label>
    </div>
  );
}
