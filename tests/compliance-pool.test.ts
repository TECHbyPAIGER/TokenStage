
import { describe, expect, it, beforeEach } from "vitest";
import { Cl } from "@stacks/transactions";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const operator1 = accounts.get("wallet_1")!;
const operator2 = accounts.get("wallet_2")!;
const liquidityProvider = accounts.get("wallet_3")!;
const complianceAuthority = accounts.get("wallet_4")!;

/*
  The test below is an example. To learn more, read the testing documentation here:
  https://docs.hiro.so/stacks/clarinet-js-sdk
*/

describe("TokenStage Compliance Pool", () => {
  beforeEach(() => {
    // Reset state before each test
  });

  describe("Operator Registration", () => {
    it("should allow operators to register with minimum deposit", () => {
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "register-operator",
        [],
        operator1
      );
      
      expect(result).toBeOk(Cl.bool(true));
      
      // Verify operator registration
      const operatorInfo = simnet.callReadOnlyFn(
        "compliance-pool",
        "get-operator-info",
        [Cl.principal(operator1)],
        deployer
      );
      
      expect(operatorInfo.result).toBeSome();
      
      // Check that total operators count increased
      const totalOperators = simnet.callReadOnlyFn(
        "compliance-pool",
        "get-total-operators",
        [],
        deployer
      );
      
      expect(totalOperators.result).toBeUint(1);
    });

    it("should prevent duplicate operator registration", () => {
      // First registration should succeed
      simnet.callPublicFn(
        "compliance-pool",
        "register-operator",
        [],
        operator1
      );
      
      // Second registration should fail
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "register-operator",
        [],
        operator1
      );
      
      expect(result).toBeErr(Cl.uint(105)); // err-already-registered
    });

    it("should track operator details correctly", () => {
      simnet.callPublicFn(
        "compliance-pool",
        "register-operator",
        [],
        operator1
      );
      
      const operatorInfo = simnet.callReadOnlyFn(
        "compliance-pool",
        "get-operator-info",
        [Cl.principal(operator1)],
        deployer
      );
      
      const info = operatorInfo.result.expectSome().expectTuple();
      expect(info["deposit-amount"]).toBeUint(1000000); // min-operator-deposit
      expect(info["compliance-score"]).toBeUint(100);
      expect(info["status"]).toBeAscii("active");
    });
  });

  describe("Liquidity Management", () => {
    it("should allow liquidity deposits with fee calculation", () => {
      const depositAmount = 1000000; // 1 STX
      const expectedFee = 1000; // 0.1%
      const expectedNetDeposit = depositAmount - expectedFee;
      
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "deposit-liquidity",
        [Cl.uint(depositAmount)],
        liquidityProvider
      );
      
      expect(result).toBeOk(Cl.uint(expectedNetDeposit));
      
      // Check deposit tracking
      const deposit = simnet.callReadOnlyFn(
        "compliance-pool",
        "get-liquidity-deposit",
        [Cl.principal(liquidityProvider)],
        deployer
      );
      
      expect(deposit.result).toBeUint(expectedNetDeposit);
    });

    it("should allow liquidity withdrawals", () => {
      const depositAmount = 1000000;
      const withdrawAmount = 500000;
      
      // First deposit
      simnet.callPublicFn(
        "compliance-pool",
        "deposit-liquidity",
        [Cl.uint(depositAmount)],
        liquidityProvider
      );
      
      // Then withdraw
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "withdraw-liquidity",
        [Cl.uint(withdrawAmount)],
        liquidityProvider
      );
      
      expect(result).toBeOk(Cl.uint(withdrawAmount));
    });

    it("should prevent withdrawal of more than deposited", () => {
      const depositAmount = 500000;
      const withdrawAmount = 1000000; // More than deposited
      
      simnet.callPublicFn(
        "compliance-pool",
        "deposit-liquidity",
        [Cl.uint(depositAmount)],
        liquidityProvider
      );
      
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "withdraw-liquidity",
        [Cl.uint(withdrawAmount)],
        liquidityProvider
      );
      
      expect(result).toBeErr(Cl.uint(102)); // err-insufficient-funds
    });
  });

  describe("Compliance Management", () => {
    beforeEach(() => {
      // Register an operator for compliance tests
      simnet.callPublicFn(
        "compliance-pool",
        "register-operator",
        [],
        operator1
      );
      
      // Set compliance authority
      simnet.callPublicFn(
        "compliance-pool",
        "set-compliance-authority",
        [Cl.principal(complianceAuthority)],
        deployer
      );
    });

    it("should allow compliance authority to set flags", () => {
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "set-compliance-flag",
        [
          Cl.principal(operator1),
          Cl.stringAscii("kyc-incomplete"),
          Cl.uint(30)
        ],
        complianceAuthority
      );
      
      expect(result).toBeOk(Cl.bool(true));
      
      // Check flag was set
      const flag = simnet.callReadOnlyFn(
        "compliance-pool",
        "get-compliance-flag",
        [Cl.principal(operator1), Cl.stringAscii("kyc-incomplete")],
        deployer
      );
      
      expect(flag.result).toBeSome();
    });

    it("should allow compliance authority to resolve flags", () => {
      // First set a flag
      simnet.callPublicFn(
        "compliance-pool",
        "set-compliance-flag",
        [
          Cl.principal(operator1),
          Cl.stringAscii("kyc-incomplete"),
          Cl.uint(30)
        ],
        complianceAuthority
      );
      
      // Then resolve it
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "resolve-compliance-flag",
        [
          Cl.principal(operator1),
          Cl.stringAscii("kyc-incomplete")
        ],
        complianceAuthority
      );
      
      expect(result).toBeOk(Cl.bool(true));
    });

    it("should prevent non-authority from setting flags", () => {
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "set-compliance-flag",
        [
          Cl.principal(operator1),
          Cl.stringAscii("suspicious-activity"),
          Cl.uint(80)
        ],
        operator2 // Not the compliance authority
      );
      
      expect(result).toBeErr(Cl.uint(100)); // err-owner-only
    });
  });

  describe("Fee Calculations", () => {
    it("should calculate compliance fees correctly", () => {
      const amounts = [100000, 500000, 1000000, 10000000];
      const expectedFees = [100, 500, 1000, 10000]; // 0.1% of each
      
      amounts.forEach((amount, index) => {
        const fee = simnet.callReadOnlyFn(
          "compliance-pool",
          "calculate-compliance-fee",
          [Cl.uint(amount)],
          deployer
        );
        
        expect(fee.result).toBeUint(expectedFees[index]);
      });
    });
  });

  describe("Operator Withdrawal", () => {
    it("should allow compliant operators to withdraw deposits", () => {
      // Register operator
      simnet.callPublicFn(
        "compliance-pool",
        "register-operator",
        [],
        operator1
      );
      
      // Withdraw deposit
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "operator-withdraw-deposit",
        [],
        operator1
      );
      
      expect(result).toBeOk(Cl.uint(1000000)); // min-operator-deposit
      
      // Verify operator is no longer registered
      const operatorInfo = simnet.callReadOnlyFn(
        "compliance-pool",
        "get-operator-info",
        [Cl.principal(operator1)],
        deployer
      );
      
      expect(operatorInfo.result).toBeNone();
    });

    it("should prevent unregistered operators from withdrawing", () => {
      const { result } = simnet.callPublicFn(
        "compliance-pool",
        "operator-withdraw-deposit",
        [],
        operator1
      );
      
      expect(result).toBeErr(Cl.uint(106)); // err-not-registered
    });
  });
});
