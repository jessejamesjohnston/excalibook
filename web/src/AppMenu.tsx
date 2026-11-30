// SPDX-License-Identifier: MIT
// Excalibook's main menu and welcome screen: Excalidraw's own items, minus
// the ones that need a server, plus Settings (which holds About). Open, Save and Save as are the
// page's own (fileCommands.ts), which ask before replacing a drawing with
// changes and keep the drawing's file.
import { MainMenu, WelcomeScreen } from "@excalidraw/excalidraw";
import { Icon } from "./icons";
import { strings } from "./strings";

/** The main menu (the ☰ button). */
export function AppMenu({ onOpen, onSave, onSaveAs, onSettings }: {
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onSettings: () => void;
}) {
  return (
    <MainMenu>
      <MainMenu.Item onSelect={onOpen} icon={openIcon} shortcut="Ctrl+O">
        {strings.open}
      </MainMenu.Item>
      {/* The drawing's file is the page's (fileCommands.ts): Save goes back to it, or asks. */}
      <MainMenu.Item onSelect={onSave} icon={saveIcon} shortcut="Ctrl+S">
        {strings.save}
      </MainMenu.Item>
      <MainMenu.Item onSelect={onSaveAs} icon={saveIcon} shortcut="Ctrl+Shift+S">
        {strings.saveAs}
      </MainMenu.Item>
      <MainMenu.DefaultItems.SaveAsImage />
      {/* No Command palette: Excalidraw 0.18.1 doesn't export the palette
          itself, so its menu item (and Ctrl+/) would open nothing. */}
      <MainMenu.DefaultItems.SearchMenu />
      <MainMenu.DefaultItems.Help />
      <MainMenu.DefaultItems.ClearCanvas />
      <MainMenu.Separator />
      <MainMenu.Item onSelect={onSettings} icon={<Icon name="settings" className="xb-menuicon" />} shortcut="Ctrl+,">
        {strings.settingsMenu}
      </MainMenu.Item>
      <MainMenu.Separator />
      <MainMenu.DefaultItems.ToggleTheme />
      <MainMenu.DefaultItems.ChangeCanvasBackground />
    </MainMenu>
  );
}

/** What an empty canvas shows. */
export function AppWelcome({ onOpen }: { onOpen: () => void }) {
  return (
    <WelcomeScreen>
      <WelcomeScreen.Hints.MenuHint />
      <WelcomeScreen.Hints.ToolbarHint />
      <WelcomeScreen.Hints.HelpHint />
      <WelcomeScreen.Center>
        <WelcomeScreen.Center.Logo>
          <span className="xb-logo">{strings.appName}</span>
        </WelcomeScreen.Center.Logo>
        <WelcomeScreen.Center.Heading>
          {strings.tagline}
        </WelcomeScreen.Center.Heading>
        <WelcomeScreen.Center.Menu>
          <WelcomeScreen.Center.MenuItem onSelect={onOpen} icon={openIcon} shortcut="Ctrl+O">
            {strings.open}
          </WelcomeScreen.Center.MenuItem>
          <WelcomeScreen.Center.MenuItemHelp />
        </WelcomeScreen.Center.Menu>
      </WelcomeScreen.Center>
    </WelcomeScreen>
  );
}

const saveIcon = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14" />
  </svg>
);

const openIcon = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7.5V18a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9.5a1 1 0 0 0-1-1h-7l-2-2.5H5a1 1 0 0 0-1 1z" />
  </svg>
);

/** The gear at the top end of the canvas: opens Settings (rule 7 of the family checklist). */
export function SettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="xb-gear" onClick={onClick} aria-label={strings.settingsMenu} title={`${strings.settingsMenu} (Ctrl+,)`}>
      <Icon name="settings" />
    </button>
  );
}
