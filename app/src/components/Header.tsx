import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../App.css';

export function Header() {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">BR</div>
        <div>
          <p className="eyebrow">BlindRoll</p>
          <h1 className="headline">Encrypted dice powered by Zama FHE</h1>
        </div>
      </div>
      <ConnectButton />
    </header>
  );
}
