import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { BlindRoll, BlindRoll__factory } from "../types";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("BlindRoll")) as BlindRoll__factory;
  const blindRollContract = (await factory.deploy()) as BlindRoll;
  const contractAddress = await blindRollContract.getAddress();

  return { blindRollContract, contractAddress };
}

describe("BlindRoll", function () {
  let signers: Signers;
  let blindRollContract: BlindRoll;
  let contractAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn(`This hardhat test suite cannot run on Sepolia Testnet`);
      this.skip();
    }

    ({ blindRollContract, contractAddress } = await deployFixture());
  });

  it("mints encrypted points on deposit", async function () {
    const tx = await blindRollContract.connect(signers.alice).deposit({ value: ethers.parseEther("1") });
    await tx.wait();

    const encryptedBalance = await blindRollContract.getEncryptedBalance(signers.alice.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      contractAddress,
      signers.alice,
    );

    expect(clearBalance).to.eq(1_000_000);
  });

  it("rewards a correct guess with 10,000 points", async function () {
    const tx = await blindRollContract.connect(signers.alice).deposit({ value: ethers.parseEther("1") });
    await tx.wait();

    const rollTx = await blindRollContract.connect(signers.alice).startRound();
    await rollTx.wait();

    const stateAfterRoll = await blindRollContract.getRoundState(signers.alice.address);
    const diceValue = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      stateAfterRoll[0],
      contractAddress,
      signers.alice,
    );
    expect(diceValue).to.be.gte(1);
    expect(diceValue).to.be.lte(6);

    const guessIsBig = diceValue >= 4;
    const encryptedGuess = await fhevm
      .createEncryptedInput(contractAddress, signers.alice.address)
      .addBool(guessIsBig)
      .encrypt();

    const guessTx = await blindRollContract
      .connect(signers.alice)
      .submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);
    await guessTx.wait();

    const encryptedBalance = await blindRollContract.getEncryptedBalance(signers.alice.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      contractAddress,
      signers.alice,
    );
    expect(clearBalance).to.eq(1_010_000);

    const finalState = await blindRollContract.getRoundState(signers.alice.address);
    const winFlag = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      finalState[2],
      contractAddress,
      signers.alice,
    );
    expect(winFlag).to.eq(1);
  });

  it("keeps balance unchanged for a wrong guess", async function () {
    const tx = await blindRollContract.connect(signers.alice).deposit({ value: ethers.parseEther("1") });
    await tx.wait();

    const rollTx = await blindRollContract.connect(signers.alice).startRound();
    await rollTx.wait();

    const stateAfterRoll = await blindRollContract.getRoundState(signers.alice.address);
    const diceValue = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      stateAfterRoll[0],
      contractAddress,
      signers.alice,
    );

    const guessIsBig = diceValue < 4;
    const encryptedGuess = await fhevm
      .createEncryptedInput(contractAddress, signers.alice.address)
      .addBool(guessIsBig)
      .encrypt();

    const guessTx = await blindRollContract
      .connect(signers.alice)
      .submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);
    await guessTx.wait();

    const encryptedBalance = await blindRollContract.getEncryptedBalance(signers.alice.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      contractAddress,
      signers.alice,
    );

    expect(clearBalance).to.eq(1_000_000);
  });
});
