import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const config = getDefaultConfig({
  appName: 'BlindRoll',
  projectId: '4cbb9ba1cba1d2f694c3c6c12a0b3b66',
  chains: [sepolia],
  ssr: false,
});
