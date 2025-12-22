import { useEffect, useMemo, useState } from 'react';
import { Contract, ZeroHash, parseEther } from 'ethers';
import { useAccount, useReadContract } from 'wagmi';

import { CONTRACT_ADDRESS, CONTRACT_ABI } from '../config/contracts';
import { Header } from './Header';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { useEthersSigner } from '../hooks/useEthersSigner';
import '../App.css';

type RoundState = readonly [string, string, string, boolean, bigint];

const POINTS_PER_ETH = 1_000_000n;

export function BlindRollApp() {
  const { address, isConnected } = useAccount();
  const { instance, isLoading: isZamaLoading, error: zamaError } = useZamaInstance();
  const signer = useEthersSigner();

  const [ethAmount, setEthAmount] = useState('0.05');
  const [isDepositing, setIsDepositing] = useState(false);
  const [isRolling, setIsRolling] = useState(false);
  const [isGuessing, setIsGuessing] = useState(false);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [decryptResult, setDecryptResult] = useState<{ balance?: bigint; dice?: number; win?: number }>({});
  const contractReady = CONTRACT_ADDRESS !== '0x0000000000000000000000000000000000000000';

  const { data: encryptedBalance, refetch: refetchBalance } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getEncryptedBalance',
    args: address ? [address] : undefined,
    query: { enabled: !!address && contractReady },
  });

  const { data: rawRoundState, refetch: refetchRound } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getRoundState',
    args: address ? [address] : undefined,
    query: { enabled: !!address && contractReady },
  });

  const roundState = rawRoundState as RoundState | undefined;
  const awaitingGuess = roundState?.[3] ?? false;
  const roundsPlayed = roundState?.[4] ? Number(roundState[4]) : 0;

  useEffect(() => {
    setDecryptResult({});
  }, [encryptedBalance, roundState?.[0], roundState?.[2]]);

  const estimatedPoints = useMemo(() => {
    const value = Number(ethAmount || '0');
    if (Number.isNaN(value) || value <= 0) {
      return 0;
    }
    return Math.floor(value * Number(POINTS_PER_ETH));
  }, [ethAmount]);

  const handleDeposit = async () => {
    if (!address) {
      setError('Connect a wallet to deposit.');
      return;
    }
    if (!contractReady) {
      setError('Deploy the contract and update the address first.');
      return;
    }
    if (!ethAmount || Number(ethAmount) <= 0) {
      setError('Enter an ETH amount to convert.');
      return;
    }

    try {
      setError(null);
      setStatus('Waiting for deposit confirmation...');
      setIsDepositing(true);
      const signerInstance = await signer;
      if (!signerInstance) {
        throw new Error('No signer available');
      }
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signerInstance);
      const tx = await contract.deposit({ value: parseEther(ethAmount) });
      await tx.wait();

      setStatus('Deposit confirmed on-chain.');
      await refetchBalance();
      setDecryptResult({});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Deposit failed';
      setError(message);
    } finally {
      setIsDepositing(false);
    }
  };

  const handleRoll = async () => {
    if (!address) {
      setError('Connect a wallet to roll.');
      return;
    }
    if (!contractReady) {
      setError('Deploy the contract and update the address first.');
      return;
    }
    try {
      setError(null);
      setStatus('Rolling encrypted dice...');
      setIsRolling(true);
      const signerInstance = await signer;
      if (!signerInstance) {
        throw new Error('No signer available');
      }
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signerInstance);
      const tx = await contract.startRound();
      await tx.wait();
      setStatus('Dice ready. Submit your encrypted guess.');
      await refetchRound();
      setDecryptResult({});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start round';
      setError(message);
    } finally {
      setIsRolling(false);
    }
  };

  const handleGuess = async (isBig: boolean) => {
    if (!address) {
      setError('Connect a wallet to guess.');
      return;
    }
    if (!contractReady) {
      setError('Deploy the contract and update the address first.');
      return;
    }
    if (!awaitingGuess) {
      setError('Roll an encrypted dice first.');
      return;
    }
    if (!instance) {
      setError('Encryption service is still loading.');
      return;
    }
    try {
      setError(null);
      setStatus('Encrypting your guess with Zama...');
      setIsGuessing(true);
      const signerInstance = await signer;
      if (!signerInstance) {
        throw new Error('No signer available');
      }

      const encryptedGuess = await instance
        .createEncryptedInput(CONTRACT_ADDRESS, address)
        .addBool(isBig)
        .encrypt();

      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signerInstance);
      const tx = await contract.submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);
      await tx.wait();

      setStatus('Guess submitted. Decrypt to reveal outcome.');
      await Promise.all([refetchRound(), refetchBalance()]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Guess failed';
      setError(message);
    } finally {
      setIsGuessing(false);
    }
  };

  const decryptState = async () => {
    if (!address || !instance) {
      setError('Connect wallet and wait for encryption to load.');
      return;
    }
    if (!contractReady) {
      setError('Deploy the contract and update the address first.');
      return;
    }
    if (!roundState && !encryptedBalance) {
      setError('Nothing to decrypt yet.');
      return;
    }
    try {
      setIsDecrypting(true);
      setError(null);
      setStatus('Requesting secure decryption...');
      const signerInstance = await signer;
      if (!signerInstance) {
        throw new Error('No signer available');
      }

      const handles: { handle: string; contractAddress: string }[] = [];
      if (encryptedBalance && encryptedBalance !== ZeroHash) {
        handles.push({ handle: encryptedBalance as string, contractAddress: CONTRACT_ADDRESS });
      }
      if (roundState?.[0] && roundState[0] !== ZeroHash) {
        handles.push({ handle: roundState[0] as string, contractAddress: CONTRACT_ADDRESS });
      }
      if (roundState?.[2] && roundState[2] !== ZeroHash) {
        handles.push({ handle: roundState[2] as string, contractAddress: CONTRACT_ADDRESS });
      }

      if (!handles.length) {
        setError('No encrypted values to decrypt yet.');
        return;
      }

      const keypair = instance.generateKeypair();
      const startTimeStamp = Math.floor(Date.now() / 1000).toString();
      const durationDays = '7';
      const contractAddresses = [CONTRACT_ADDRESS];

      const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimeStamp, durationDays);
      const signature = await signerInstance.signTypedData(
        eip712.domain,
        {
          UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification,
        },
        eip712.message
      );

      const result = await instance.userDecrypt(
        handles,
        keypair.privateKey,
        keypair.publicKey,
        signature.replace('0x', ''),
        contractAddresses,
        address,
        startTimeStamp,
        durationDays
      );

      const next = {
        balance:
          encryptedBalance && result[encryptedBalance as string] !== undefined
            ? BigInt(result[encryptedBalance as string])
            : undefined,
        dice: roundState?.[0] && result[roundState[0] as string] !== undefined ? Number(result[roundState[0] as string]) : undefined,
        win: roundState?.[2] && result[roundState[2] as string] !== undefined ? Number(result[roundState[2] as string]) : undefined,
      };

      setDecryptResult(next);
      setStatus('Decryption complete.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to decrypt';
      setError(message);
    } finally {
      setIsDecrypting(false);
    }
  };

  const renderBadge = (label: string, value: string) => (
    <div className="pill">
      <span className="pill-label">{label}</span>
      <span className="pill-value">{value}</span>
    </div>
  );

  return (
    <div className="app-shell">
      <Header />

      <main className="content">
        <section className="hero">
          <div>
            <p className="eyebrow">Play privately</p>
            <h2 className="title">Guess big or small without leaking a single bit.</h2>
            <p className="muted">
              Swap ETH for hidden points, roll an on-chain encrypted dice, and submit your encrypted guess. Wins add
              10,000 points instantly.
            </p>
          </div>
          <div className="stat-row">
            {renderBadge('Rate', '1 ETH → 1,000,000 pts')}
            {renderBadge('Reward', '+10,000 pts on win')}
            {renderBadge('Network', 'Sepolia FHE')}
          </div>
        </section>

        <section className="grid">
          <article className="card wide">
            <header className="card-header">
              <div>
                <p className="eyebrow">Deposit</p>
                <h3 className="card-title">Convert ETH to encrypted points</h3>
              </div>
              <div className="hint">Encrypted balance stays on-chain</div>
            </header>
            <div className="card-body">
              <div className="input-row">
                <label htmlFor="ethAmount">ETH amount</label>
                <input
                  id="ethAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={ethAmount}
                  onChange={(e) => setEthAmount(e.target.value)}
                />
                <div className="quick-row">
                  <button type="button" onClick={() => setEthAmount('0.05')}>
                    0.05
                  </button>
                  <button type="button" onClick={() => setEthAmount('0.1')}>
                    0.10
                  </button>
                  <button type="button" onClick={() => setEthAmount('0.25')}>
                    0.25
                  </button>
                </div>
              </div>
              <div className="summary-row">
                <div>
                  <p className="muted">Estimated points</p>
                  <p className="value">{estimatedPoints.toLocaleString()} pts</p>
                </div>
                <button
                  className="primary"
                  onClick={handleDeposit}
                  disabled={!isConnected || isDepositing || !contractReady}
                >
                  {isDepositing ? 'Processing...' : 'Deposit ETH'}
                </button>
              </div>
              <div className="balance-row">
                <div>
                  <p className="muted">Encrypted balance</p>
                  <p className="value">
                    {decryptResult.balance !== undefined
                      ? `${decryptResult.balance.toLocaleString()} pts`
                      : encryptedBalance && encryptedBalance !== ZeroHash
                        ? 'Encrypted — decrypt to view'
                        : '0 pts'}
                  </p>
                </div>
                <button
                  className="ghost"
                  onClick={decryptState}
                  disabled={isDecrypting || !isConnected || !contractReady}
                >
                  {isDecrypting ? 'Decrypting...' : 'Decrypt my state'}
                </button>
              </div>
            </div>
          </article>

          <article className="card">
            <header className="card-header">
              <div>
                <p className="eyebrow">Game</p>
                <h3 className="card-title">Roll & Guess</h3>
              </div>
              <div className="hint">{awaitingGuess ? 'Dice locked in. Submit a guess.' : 'Roll to begin.'}</div>
            </header>
            <div className="card-body">
              <div className="status-block">
                <div>
                  <p className="muted">Current dice</p>
                  <p className="value">
                    {decryptResult.dice !== undefined
                      ? decryptResult.dice
                      : roundState?.[0] && roundState[0] !== ZeroHash
                        ? 'Encrypted'
                        : 'Not rolled'}
                  </p>
                </div>
                <div>
                  <p className="muted">Last result</p>
                  <p className={`badge ${decryptResult.win === 1 ? 'success' : decryptResult.win === 0 ? 'muted-badge' : ''}`}>
                    {decryptResult.win === 1
                      ? 'Win +10k'
                      : decryptResult.win === 0
                        ? 'No reward'
                        : 'Decrypt to reveal'}
                  </p>
                </div>
                <div>
                  <p className="muted">Rounds played</p>
                  <p className="value">{roundsPlayed}</p>
                </div>
              </div>
              <div className="actions-row">
                <button className="primary" onClick={handleRoll} disabled={!isConnected || isRolling || !contractReady}>
                  {isRolling ? 'Rolling...' : 'Roll dice'}
                </button>
                <div className="guess-buttons">
                  <button
                    className="ghost"
                    onClick={() => handleGuess(true)}
                    disabled={!awaitingGuess || isGuessing || !instance || !contractReady}
                  >
                    {isGuessing ? 'Submitting...' : 'Guess Big (4-6)'}
                  </button>
                  <button
                    className="ghost"
                    onClick={() => handleGuess(false)}
                    disabled={!awaitingGuess || isGuessing || !instance || !contractReady}
                  >
                    {isGuessing ? 'Submitting...' : 'Guess Small (1-3)'}
                  </button>
                </div>
              </div>
              <p className="muted small">
                Guesses are encrypted with Zama before hitting the chain. Rewards are added to your encrypted balance.
              </p>
            </div>
          </article>

          <article className="card">
            <header className="card-header">
              <div>
                <p className="eyebrow">Status</p>
                <h3 className="card-title">Session updates</h3>
              </div>
            </header>
            <div className="card-body">
              <div className="status-panel">
                <p className="label">Activity</p>
                <p className="muted">{status || 'Ready to play.'}</p>
              </div>
              <div className="status-panel">
                <p className="label">Zama Relayer</p>
                <p className="muted">
                  {isZamaLoading ? 'Initializing secure channel...' : zamaError ? 'Relayer error' : 'Ready'}
                </p>
              </div>
              {!contractReady && (
                <div className="alert">
                  Deploy BlindRoll on Sepolia and update <code>app/src/config/contracts.ts</code> with the address to enable gameplay.
                </div>
              )}
              {(error || zamaError) && (
                <div className="alert">
                  {error || zamaError}
                </div>
              )}
            </div>
          </article>
        </section>

        <footer className="footer">
          <p className="muted small">
            BlindRoll runs entirely on encrypted inputs. Keep your wallet connected when decrypting so the relayer can verify your request.
          </p>
        </footer>
      </main>
    </div>
  );
}
