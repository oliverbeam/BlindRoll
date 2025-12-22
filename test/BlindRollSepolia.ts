import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm, deployments } from "hardhat";
import { expect } from "chai";
import { BlindRoll } from "../types";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Signers = {
  alice: HardhatEthersSigner;
};

describe("BlindRollSepolia", function () {
  let signers: Signers;
  let blindRollContract: BlindRoll;
  let contractAddress: string;
  let step: number;
  let steps: number;

  function progress(message: string) {
    console.log(`${++step}/${steps} ${message}`);
  }

  before(async function () {
    if (fhevm.isMock) {
      console.warn(`This hardhat test suite can only run on Sepolia Testnet`);
      this.skip();
    }

    try {
      const deployment = await deployments.get("BlindRoll");
      blindRollContract = (await ethers.getContractAt("BlindRoll", deployment.address)) as BlindRoll;
      contractAddress = deployment.address;
    } catch (e) {
      (e as Error).message += ". Call 'npx hardhat deploy --network sepolia'";
      throw e;
    }

    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { alice: ethSigners[0] };
  });

  beforeEach(async () => {
    step = 0;
    steps = 0;
  });

  it("deposits, rolls, and rewards a correct guess", async function () {
    steps = 10;
    this.timeout(5 * 40000);

    const depositValue = ethers.parseEther("0.001");

    progress(`Depositing ${depositValue} wei for points...`);
    const depositTx = await blindRollContract.connect(signers.alice).deposit({ value: depositValue });
    await depositTx.wait();

    progress("Rolling dice...");
    const rollTx = await blindRollContract.connect(signers.alice).startRound();
    await rollTx.wait();

    progress("Fetching round state...");
    const stateAfterRoll = await blindRollContract.getRoundState(signers.alice.address);
    const diceValue = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      stateAfterRoll[0],
      contractAddress,
      signers.alice,
    );
    progress(`Dice value is ${diceValue}`);
    expect(diceValue).to.be.gte(1);
    expect(diceValue).to.be.lte(6);

    const guessIsBig = diceValue >= 4;
    progress(`Encrypting guess (${guessIsBig ? "big" : "small"})...`);
    const encryptedGuess = await fhevm
      .createEncryptedInput(contractAddress, signers.alice.address)
      .addBool(guessIsBig)
      .encrypt();

    progress("Submitting guess...");
    const guessTx = await blindRollContract
      .connect(signers.alice)
      .submitGuess(encryptedGuess.handles[0], encryptedGuess.inputProof);
    await guessTx.wait();

    progress("Decrypting round result...");
    const finalState = await blindRollContract.getRoundState(signers.alice.address);
    const winFlag = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      finalState[2],
      contractAddress,
      signers.alice,
    );
    expect(winFlag).to.eq(1);

    progress("Decrypting balance...");
    const encryptedBalance = await blindRollContract.getEncryptedBalance(signers.alice.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      contractAddress,
      signers.alice,
    );

    const pointsPerEth = await blindRollContract.POINTS_PER_ETH();
    const expectedBase = (depositValue * pointsPerEth) / ethers.WeiPerEther;
    const expectedBalance = expectedBase + BigInt(10_000);
    progress(`Clear balance is ${clearBalance}`);
    expect(clearBalance).to.eq(expectedBalance);
  });
});
