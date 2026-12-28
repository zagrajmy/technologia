import { useState } from "react";

import {
  THEME_COLOURS,
  THEME_PRESETS,
  type LibraryServiceProtocol,
  type ThemeColour,
  type ThemePreset,
} from "../../../pacts";
import { useWorkspace } from "./services";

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

/**
 * The theme of the open library: a pre-made or saved theme, its replaced colours and the grid.
 * `service` comes from the page: the panel lives in the overlay layer, outside the page that gives the canvas.
 */
export function ThemePanel({ service }: { service: LibraryServiceProtocol }) {
  const { library } = useWorkspace();
  const { theme } = library;
  const { colours, lowContrast } = service.palette();
  const choices = service.themeChoices();
  const currentSaved = choices.saved.find((saved) => saved.current);
  const [name, setName] = useState("");

  return (
    <div className="panel">
      <h2>Theme of this library</h2>
      <p>Everyone who shares the library sees the same canvas.</p>
      <fieldset className="chips">
        <legend className="visually-hidden">Theme</legend>
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="chip theme-chip"
            aria-pressed={choices.preset === preset}
            onClick={() => service.setThemePreset(preset)}
          >
            {PRESET_NAMES[preset]}
          </button>
        ))}
        {choices.saved.map((saved) => (
          <button
            key={saved.id}
            type="button"
            className="chip theme-chip"
            aria-pressed={saved.current}
            onClick={() => service.setSavedTheme(saved.id)}
          >
            {saved.name}
          </button>
        ))}
        {choices.unsaved && (
          <button
            type="button"
            className="chip theme-chip"
            aria-pressed={choices.unsaved === "current"}
            onClick={() => service.restoreUnsavedTheme()}
          >
            Unsaved
          </button>
        )}
      </fieldset>
      {choices.unsaved === "current" && (
        <form
          className="theme-save"
          onSubmit={(event) => {
            event.preventDefault();
            service.saveTheme(name);
            setName("");
          }}
        >
          <input
            aria-label="Name of the new theme"
            placeholder="Name of the new theme"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit">Save theme</button>
        </form>
      )}
      {currentSaved && (
        <button
          type="button"
          className="danger"
          onClick={() => service.deleteTheme(currentSaved.id)}
        >
          Delete theme {currentSaved.name}
        </button>
      )}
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
