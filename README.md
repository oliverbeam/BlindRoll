# BlindRoll

BlindRoll is a privacy-first on-chain dice game built with Zama FHEVM. Players swap ETH for encrypted points, roll an
encrypted dice, and submit an encrypted big-or-small guess. The contract decides the outcome on-chain without exposing
the dice result or the guess to the public.

## Overview

BlindRoll focuses on three goals:

- Keep player intent private (guesses are encrypted on-chain).
- Keep game outcomes private until the player decrypts them.
- Keep fairness verifiable (randomness is generated inside the FHEVM runtime).

This is a complete stack project: a Solidity contract, Hardhat tasks/tests, and a React + Vite frontend that uses Zama's
relayer to encrypt and decrypt user data.

## Problems Solved

Traditional on-chain games leak private choices, enabling front-running and copy-trading. BlindRoll addresses this by:

- Encrypting guesses and balances so they are never revealed on-chain.
- Generating dice values via FHE random generation rather than off-chain RNG.
- Allowing only the player to decrypt their data with the Zama relayer flow.
- Keeping all reward logic fully deterministic and auditable in the contract.

## Advantages

- Privacy by default: guesses, balances, and win flags are stored as encrypted values.
- Fair randomness: dice values are created using FHEVM `rand` inside the contract.
- Simple economics: fixed conversion rate and fixed reward per win.
- Minimal trust: gameplay happens on-chain; the relayer is used only for encryption/decryption.
- Clear UX: the frontend guides deposit, roll, guess, and decrypt steps in one flow.

## Game Rules

- Points conversion: 1 ETH -> 1,000,000 points.
- Dice: random integer in [1, 6], encrypted on-chain.
- Guess: big is true, small is false.
- Big threshold: 4, 5, 6 are big; 1, 2, 3 are small.
- Reward: +10,000 points on a correct guess; 0 on a miss.
- Points are internal to the game and stored as encrypted balances (not an ERC-20 token).

## Smart Contract Details

Contract: `contracts/BlindRoll.sol`

Key constants:

- `POINTS_PER_ETH = 1_000_000`
- `GUESS_REWARD = 10_000`

Main functions:

- `deposit()` (payable): converts ETH to encrypted points.
- `startRound()`: generates an encrypted dice value in [1, 6].
- `submitGuess(externalEbool encryptedGuess, bytes inputProof)`: compares encrypted guess to encrypted dice result and
  mints reward if correct.
- `getEncryptedBalance(address player)`: returns encrypted balance handle.
- `getRoundState(address player)`: returns encrypted dice, guess flag, win flag, and round metadata.

Encrypted types in use:

- `euint64` for balances and rewards.
- `euint8` for dice and flags.
- `ebool` for encrypted guess comparison.

## Encryption and Relayer Flow

BlindRoll uses Zama's relayer to encrypt and decrypt user data:

1. The frontend initializes the Zama relayer SDK.
2. A user guess is encrypted client-side and sent to `submitGuess`.
3. Encrypted values are stored in the contract and remain opaque on-chain.
4. When the user requests decryption, the relayer verifies and returns clear values to the user only.

See `docs/zama_llm.md` and `docs/zama_doc_relayer.md` for the Zama specifics.

## Frontend

The frontend lives in `app/` and provides the full gameplay flow:

- Connect wallet via RainbowKit.
- Deposit ETH to mint encrypted points.
- Roll encrypted dice and submit encrypted guess.
- Decrypt current balance, dice value, and win flag using the relayer.

Implementation notes:

- Contract reads use `viem` (`useReadContract`).
- Contract writes use `ethers` with a signer.
- The contract address and ABI are defined in `app/src/config/contracts.ts`.
- The UI assumes Sepolia FHE network connectivity.

## Technology Stack

Smart contracts:

- Solidity 0.8.27
- Hardhat + hardhat-deploy
- Zama FHEVM (`@fhevm/solidity`, `@fhevm/hardhat-plugin`)
- TypeChain (ethers v6 bindings)

Frontend:

- React 19 + Vite
- wagmi + RainbowKit
- viem (read operations)
- ethers (write operations)
- Zama Relayer SDK (`@zama-fhe/relayer-sdk`)

Tooling:

- TypeScript
- ESLint
- Solidity coverage and gas reporter

## Repository Layout

```
contracts/        Solidity contracts (BlindRoll, FHECounter example)
deploy/           Deployment scripts (Hardhat Deploy)
tasks/            Hardhat tasks (BlindRoll CLI helpers)
test/             Tests (local and Sepolia)
app/              Frontend React app
docs/             Zama docs used by this project
```

## Setup and Development

Prerequisites:

- Node.js 20+
- npm
- A Sepolia wallet private key (not a mnemonic)
- Infura API key for Sepolia

Install dependencies:

```bash
npm install
```

Compile and test:

```bash
npm run compile
npm run test
```

## Local Contract Workflow

You can use a local node for contract-only development and tests.

```bash
npx hardhat node
```

Deploy to the local node:

```bash
npx hardhat deploy --network hardhat
```

Note: the frontend is designed for Sepolia, not for localhost.

## Deploy to Sepolia

The Hardhat config uses `dotenv` and expects private key deployment:

- `PRIVATE_KEY`
- `INFURA_API_KEY`
- Optional: `ETHERSCAN_API_KEY`

Deploy:

```bash
npx hardhat deploy --network sepolia
```

After deploying:

1. Copy the deployed address from `deployments/sepolia`.
2. Copy the ABI from `deployments/sepolia/BlindRoll.json`.
3. Update `app/src/config/contracts.ts` with the address and ABI.

The frontend must use the contract-generated ABI directly and should not import JSON files.

## Frontend Setup

Install frontend dependencies:

```bash
cd app
npm install
```

Run the dev server:

```bash
npm run dev
```

Open the app, connect a wallet on Sepolia, and follow the deposit -> roll -> guess -> decrypt flow.

## CLI Tasks

BlindRoll includes helper tasks in `tasks/blindroll.ts`:

- Show contract address:

  ```bash
  npx hardhat task:address --network sepolia
  ```

- Decrypt balance for a player:

  ```bash
  npx hardhat task:decrypt-balance --network sepolia --player 0xYourAddress
  ```

- Roll a dice:

  ```bash
  npx hardhat task:roll --network sepolia
  ```

- Submit a guess:

  ```bash
  npx hardhat task:guess --network sepolia --guess big
  ```

## Tests

Local tests:

```bash
npm run test
```

Sepolia test flow:

```bash
npx hardhat test --network sepolia
```

## Security and Limitations

- Encrypted values are still stored on-chain as opaque handles; metadata like transaction timing is public.
- Decryption requires the relayer flow and a connected wallet for verification.
- Points are game-internal and are not a transferable token.
- There is no withdrawal mechanism; points are for gameplay only.

## Future Roadmap

- Multiple bet sizes and variable rewards.
- Leaderboards and round history (still privacy-preserving).
- Multi-round sessions with batch decrypt.
- Optional points redemption mechanics with strict access control.
- UI improvements for accessibility and mobile UX.

## License

BSD 3-Clause Clear License. See `LICENSE`.
