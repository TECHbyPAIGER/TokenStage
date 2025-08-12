;; title: TokenStage Regulatory Compliance Pool
;; version: 1.0.0
;; summary: A contract for managing regulatory compliance deposits and flags for hosted wallet operators
;; description: Provides liquidity pool functionality with regulatory oversight and compliance tracking

;; traits
;;

;; token definitions
;;

;; constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-operator (err u101))
(define-constant err-insufficient-funds (err u102))
(define-constant err-operator-suspended (err u103))
(define-constant err-invalid-amount (err u104))
(define-constant err-already-registered (err u105))
(define-constant err-not-registered (err u106))
(define-constant err-compliance-failed (err u107))

;; Minimum deposit required for hosted wallet operators
(define-constant min-operator-deposit u1000000) ;; 1 STX in micro-STX

;; Compliance pool fee rate (0.1% = 100 basis points out of 1,000,000)
(define-constant compliance-fee-rate u1000)

;; data vars
(define-data-var total-pool-balance uint u0)
(define-data-var total-operators uint u0)
(define-data-var compliance-authority principal contract-owner)

;; data maps
;; Track registered hosted wallet operators
(define-map operators principal 
    {
        deposit-amount: uint,
        compliance-score: uint,
        status: (string-ascii 20),
        registration-height: uint,
        last-audit-height: uint
    })

;; Track compliance flags for operators
(define-map compliance-flags {operator: principal, flag-type: (string-ascii 50)}
    {
        active: bool,
        severity: uint,
        created-height: uint,
        resolved-height: (optional uint)
    })

;; Track liquidity deposits from external users
(define-map liquidity-deposits principal uint)

;; Read-only functions
(define-read-only (get-operator-info (operator principal))
    (map-get? operators operator))

(define-read-only (get-total-pool-balance)
    (var-get total-pool-balance))

(define-read-only (get-total-operators)
    (var-get total-operators))

(define-read-only (get-compliance-authority)
    (var-get compliance-authority))

(define-read-only (get-compliance-flag (operator principal) (flag-type (string-ascii 50)))
    (map-get? compliance-flags {operator: operator, flag-type: flag-type}))

(define-read-only (get-liquidity-deposit (depositor principal))
    (default-to u0 (map-get? liquidity-deposits depositor)))

(define-read-only (calculate-compliance-fee (amount uint))
    (/ (* amount compliance-fee-rate) u1000000))

;; Private functions
(define-private (is-owner)
    (is-eq tx-sender contract-owner))

(define-private (is-compliance-authority)
    (is-eq tx-sender (var-get compliance-authority)))

(define-private (operator-exists (operator principal))
    (is-some (map-get? operators operator)))

(define-private (is-operator-compliant (operator principal))
    (match (map-get? operators operator)
        operator-data (and 
            (is-eq (get status operator-data) "active")
            (>= (get compliance-score operator-data) u70)) ;; Minimum 70% compliance score
        false))

;; Public functions

;; Register as a hosted wallet operator with initial deposit
(define-public (register-operator)
    (let 
        (
            (deposit-amount min-operator-deposit)
        )
        (asserts! (not (operator-exists tx-sender)) err-already-registered)
        (asserts! (>= (stx-get-balance tx-sender) deposit-amount) err-insufficient-funds)
        
        ;; Transfer deposit to contract
        (try! (stx-transfer? deposit-amount tx-sender (as-contract tx-sender)))
        
        ;; Register operator
        (map-set operators tx-sender {
            deposit-amount: deposit-amount,
            compliance-score: u100, ;; Start with perfect score
            status: "active",
            registration-height: stacks-block-height,
            last-audit-height: stacks-block-height
        })
        
        ;; Update totals
        (var-set total-pool-balance (+ (var-get total-pool-balance) deposit-amount))
        (var-set total-operators (+ (var-get total-operators) u1))
        
        (ok true)))

;; Add liquidity to the compliance pool (for external liquidity providers)
(define-public (deposit-liquidity (amount uint))
    (begin
        (asserts! (> amount u0) err-invalid-amount)
        (asserts! (>= (stx-get-balance tx-sender) amount) err-insufficient-funds)
        
        ;; Calculate compliance fee
        (let ((fee (calculate-compliance-fee amount)))
            ;; Transfer amount minus fee to contract
            (try! (stx-transfer? (- amount fee) tx-sender (as-contract tx-sender)))
            ;; Transfer fee to compliance authority
            (try! (stx-transfer? fee tx-sender (var-get compliance-authority)))
            
            ;; Update deposit tracking
            (map-set liquidity-deposits tx-sender 
                (+ (get-liquidity-deposit tx-sender) (- amount fee)))
            
            ;; Update total pool balance
            (var-set total-pool-balance (+ (var-get total-pool-balance) (- amount fee)))
            
            (ok (- amount fee)))))

;; Withdraw liquidity (for liquidity providers)
(define-public (withdraw-liquidity (amount uint))
    (let 
        (
            (current-deposit (get-liquidity-deposit tx-sender))
            (available-balance (as-contract (stx-get-balance tx-sender)))
        )
        (asserts! (> amount u0) err-invalid-amount)
        (asserts! (<= amount current-deposit) err-insufficient-funds)
        (asserts! (<= amount available-balance) err-insufficient-funds)
        
        ;; Transfer amount back to depositor
        (try! (as-contract (stx-transfer? amount tx-sender tx-sender)))
        
        ;; Update deposit tracking
        (map-set liquidity-deposits tx-sender (- current-deposit amount))
        
        ;; Update total pool balance
        (var-set total-pool-balance (- (var-get total-pool-balance) amount))
        
        (ok amount)))

;; Set compliance flag for an operator (only compliance authority)
(define-public (set-compliance-flag (operator principal) (flag-type (string-ascii 50)) (severity uint))
    (begin
        (asserts! (is-compliance-authority) err-owner-only)
        (asserts! (operator-exists operator) err-not-registered)
        
        (map-set compliance-flags {operator: operator, flag-type: flag-type} {
            active: true,
            severity: severity,
            created-height: stacks-block-height,
            resolved-height: none
        })
        
        ;; Update operator compliance score based on severity
        (match (map-get? operators operator)
            operator-data 
                (map-set operators operator 
                    (merge operator-data 
                        {compliance-score: (if (> severity u50) 
                            (if (> (get compliance-score operator-data) severity) 
                                (- (get compliance-score operator-data) severity) 
                                u0)
                            (get compliance-score operator-data))}))
            false)
        
        (ok true)))

;; Resolve compliance flag (only compliance authority)
(define-public (resolve-compliance-flag (operator principal) (flag-type (string-ascii 50)))
    (begin
        (asserts! (is-compliance-authority) err-owner-only)
        
        (match (map-get? compliance-flags {operator: operator, flag-type: flag-type})
            flag-data 
                (begin
                    (map-set compliance-flags {operator: operator, flag-type: flag-type}
                        (merge flag-data {
                            active: false,
                            resolved-height: (some stacks-block-height)
                        }))
                    (ok true))
            err-not-registered)))

;; Update compliance authority (only owner)
(define-public (set-compliance-authority (new-authority principal))
    (begin
        (asserts! (is-owner) err-owner-only)
        (var-set compliance-authority new-authority)
        (ok true)))

;; Emergency withdrawal for operators (if compliant)
(define-public (operator-withdraw-deposit)
    (match (map-get? operators tx-sender)
        operator-data 
            (begin
                (asserts! (is-operator-compliant tx-sender) err-compliance-failed)
                
                (let ((deposit-amount (get deposit-amount operator-data)))
                    ;; Transfer deposit back to operator
                    (try! (as-contract (stx-transfer? deposit-amount tx-sender tx-sender)))
                    
                    ;; Remove operator registration
                    (map-delete operators tx-sender)
                    
                    ;; Update totals
                    (var-set total-pool-balance (- (var-get total-pool-balance) deposit-amount))
                    (var-set total-operators (- (var-get total-operators) u1))
                    
                    (ok deposit-amount)))
        err-not-registered))

