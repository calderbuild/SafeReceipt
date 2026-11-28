import React, { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { Modal } from './Modal';
import { RiskCard } from './RiskCard';
import { LiabilityNotice } from './LiabilityNotice';
import { Link } from 'react-router-dom';
import { useWallet, onActiveNetwork } from '../hooks/useWallet';
import { parseApproveIntent, parseBatchPayIntent, createUnlimitedAmount } from '../lib/intentParser';
import { evaluateApprove, evaluateBatchPay } from '../lib/riskEngine';
import { recordApproval } from '../lib/approvalHistory';
import { createCanonicalDigest, computeIntentHash, computeProofHash } from '../lib/canonicalize';
import { saveDigest, addReceiptToUser, getDigest } from '../lib/storage';
import { createReceiptRegistryContract, getReadOnlyProvider, ActionType, ACTIVE_CHAIN } from '../lib/contract';
import { KNOWN_SAFE_CONTRACTS } from '../lib/knownContracts';
import { agentAvailable, parseIntent, explainRisks, isSignedIn } from '../lib/agentApi';
import { exportAndDownload } from '../lib/exportEvidence';
import { parseWalletError, isUserRejection } from '../lib/walletErrors';
import { useT } from '../lib/i18n';
import type { RiskResult } from '../lib/riskEngine';
import { messageOf } from '../lib/errors';

interface CreateReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (receiptId: string, txHash: string) => void;
}

type ActionTypeOption = 'APPROVE' | 'BATCH_PAY';
type InputMode = 'ai' | 'manual';

interface FormErrors {
  token?: string;
  spender?: string;
  amount?: string;
  csv?: string;
}

export const CreateReceiptModal: React.FC<CreateReceiptModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { address, isConnected, provider, signer } = useWallet();
  const t = useT();

  // Input mode state
  const [aiAvailable, setAiAvailable] = useState(false);
  const [inputMode, setInputMode] = useState<InputMode>('manual');
  const [naturalLanguageInput, setNaturalLanguageInput] = useState('');
  const [isParsingAI, setIsParsingAI] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [aiParseError, setAiParseError] = useState<string | null>(null);
  const [aiReasoning, setAiReasoning] = useState<string | null>(null);
  const [aiRiskExplanation, setAiRiskExplanation] = useState<string | null>(null);

  // Form state
  const [actionType, setActionType] = useState<ActionTypeOption>('APPROVE');
  const [token, setToken] = useState('');
  const [spender, setSpender] = useState('');
  const [amount, setAmount] = useState('');
  const [isUnlimited, setIsUnlimited] = useState(false);
  const [csvText, setCsvText] = useState('');

  // UI state
  const [step, setStep] = useState<'form' | 'review' | 'submitting' | 'success'>('form');
  const [riskResult, setRiskResult] = useState<RiskResult | null>(null);
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  useEffect(() => {
    agentAvailable().then((ok) => {
      setAiAvailable(ok);
      if (ok) setInputMode('ai');
    });
  }, []);

  const resetForm = () => {
    setInputMode(aiAvailable ? 'ai' : 'manual');
    setNaturalLanguageInput('');
    setIsParsingAI(false);
    setAiParseError(null);
    setAiReasoning(null);
    setAiRiskExplanation(null);
    setActionType('APPROVE');
    setToken('');
    setSpender('');
    setAmount('');
    setIsUnlimited(false);
    setCsvText('');
    setStep('form');
    setRiskResult(null);
    setFormErrors({});
    setSubmitError(null);
    setReceiptId(null);
    setTxHash(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  // AI natural language parsing
  const handleAIParse = async () => {
    if (!naturalLanguageInput.trim()) {
      setAiParseError(t('create.enterDescription'));
      return;
    }

    setIsParsingAI(true);
    setSigningIn(!isSignedIn(address));
    setAiParseError(null);
    setAiReasoning(null);

    try {
      if (!signer) throw new Error(t('create.connectFirst'));
      const intent = await parseIntent(signer, naturalLanguageInput);
      setAiReasoning(intent.reasoning);

      // Fill form with parsed data
      if (intent.actionType === 'APPROVE') {
        setActionType('APPROVE');
        setToken(intent.token);
        setSpender(intent.spender);
        setAmount(intent.amount);
        setIsUnlimited(intent.amount === createUnlimitedAmount());
      } else if (intent.actionType === 'BATCH_PAY') {
        setActionType('BATCH_PAY');
        const csvLines = intent.recipients
          .map(r => `${r.address},${r.amount}`)
          .join('\n');
        setCsvText(csvLines);
      }

      // Switch to manual mode to show parsed results
      setInputMode('manual');
      setIsParsingAI(false);
      setSigningIn(false);
    } catch (error) {
      setAiParseError(messageOf(error) || t('create.parseFailed'));
      setIsParsingAI(false);
      setSigningIn(false);
    }
  };

  const handleAnalyzeRisk = async () => {
    setFormErrors({});
    setSubmitError(null);

    if (actionType === 'APPROVE') {
      // Parse approve intent
      const parseResult = parseApproveIntent({
        token,
        spender,
        amount: isUnlimited ? createUnlimitedAmount() : amount,
      });

      if (!parseResult.success) {
        const errors: FormErrors = {};
        parseResult.errors?.forEach(e => {
          errors[e.field as keyof FormErrors] = e.message;
        });
        setFormErrors(errors);
        return;
      }

      // Evaluate risk
      const result = evaluateApprove(parseResult.data!, {
        knownContracts: [...KNOWN_SAFE_CONTRACTS],
        userAddress: address || '',
      });

      setRiskResult(result);

      // Model explanation of the triggered rules
      // Only after an AI parse, so manual users never get a surprise sign-in prompt
      if (signer && isSignedIn(address) && result.rulesTriggered.length > 0) {
        const intentContext = `Approve ${isUnlimited ? 'unlimited' : amount} tokens to ${spender}`;
        explainRisks(signer, result.rulesTriggered, result.riskScore, intentContext)
          .then(setAiRiskExplanation)
          .catch(() => setAiRiskExplanation(null));
      }

      setStep('review');
    } else {
      // Parse batch pay intent
      const parseResult = parseBatchPayIntent(csvText);

      if (!parseResult.success) {
        const errors: FormErrors = {};
        parseResult.errors?.forEach(e => {
          errors.csv = e.message;
        });
        setFormErrors(errors);
        return;
      }

      // Evaluate risk
      const result = await evaluateBatchPay(parseResult.data!.recipients, { provider: getReadOnlyProvider() });

      setRiskResult(result);

      // Model explanation of the triggered rules
      // Only after an AI parse, so manual users never get a surprise sign-in prompt
      if (signer && isSignedIn(address) && result.rulesTriggered.length > 0) {
        const intentContext = `Batch pay to ${parseResult.data!.recipients.length} recipients`;
        explainRisks(signer, result.rulesTriggered, result.riskScore, intentContext)
          .then(setAiRiskExplanation)
          .catch(() => setAiRiskExplanation(null));
      }

      setStep('review');
    }
  };

  const handleSubmit = async () => {
    if (!riskResult || !address || !provider || !signer) {
      setSubmitError(t('create.walletNotConnected'));
      return;
    }
    if (!onActiveNetwork()) {
      setSubmitError(t('create.switchNetwork', { network: ACTIVE_CHAIN.name }));
      return;
    }

    setStep('submitting');
    setSubmitError(null);

    try {
      // Build normalized intent
      let normalizedIntent: object;
      if (actionType === 'APPROVE') {
        const actualAmount = isUnlimited ? createUnlimitedAmount() : amount;
        normalizedIntent = {
          token: ethers.getAddress(token),
          spender: ethers.getAddress(spender),
          amount: actualAmount,
        };
      } else {
        const parseResult = parseBatchPayIntent(csvText);
        normalizedIntent = {
          recipients: parseResult.data!.recipients,
        };
      }

      // Create canonical digest
      const digest = createCanonicalDigest({
        actionType,
        normalizedIntent,
        riskScore: riskResult.riskScore,
        rulesTriggered: riskResult.rulesTriggered,
        liabilityNotice: riskResult.liabilityNotice,
      });

      // Compute hashes
      const intentHash = computeIntentHash(normalizedIntent);
      const proofHash = computeProofHash(digest);

      // Create contract instance
      const contract = createReceiptRegistryContract(
        provider ?? undefined,
        signer ?? undefined
      );

      if (!contract.isDeployed()) {
        // For demo: simulate success without actual contract call
        const mockReceiptId = Math.floor(Math.random() * 100000).toString();
        const mockTxHash = '0x' + Array(64).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('');

        // Save digest to localStorage
        saveDigest(mockReceiptId, digest);
        addReceiptToUser(address, mockReceiptId);

        // Record approval for repeat pattern detection
        if (actionType === 'APPROVE') {
          recordApproval(token, spender, address, (normalizedIntent as { amount: string }).amount);
        }

        setReceiptId(mockReceiptId);
        setTxHash(mockTxHash);
        setStep('success');
        onSuccess?.(mockReceiptId, mockTxHash);
        return;
      }

      // Submit to chain
      const contractActionType = actionType === 'APPROVE' ? ActionType.APPROVE : ActionType.BATCH_PAY;
      const result = await contract.createReceipt(
        contractActionType,
        intentHash,
        proofHash,
        riskResult.riskScore
      );

      // Save digest to localStorage
      saveDigest(result.receiptId, digest);
      addReceiptToUser(address, result.receiptId);

      // Record approval for repeat pattern detection
      if (actionType === 'APPROVE') {
        recordApproval(token, spender, address, (normalizedIntent as { amount: string }).amount);
      }

      setReceiptId(result.receiptId);
      setTxHash(result.txHash);
      setStep('success');
      onSuccess?.(result.receiptId, result.txHash);
    } catch (error: unknown) {
      // User cancelled - don't show error
      if (isUserRejection(error)) {
        setStep('review');
        return;
      }
      const walletError = parseWalletError(error);
      setSubmitError(`${walletError.title}: ${walletError.message}${walletError.suggestion ? `\n${walletError.suggestion}` : ''}`);
      setStep('review');
    }
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={t('create.title')}>
      {!isConnected ? (
        <div className="text-center py-8">
          <p className="text-slate-400 mb-4">{t('create.connect')}</p>
        </div>
      ) : step === 'form' ? (
        <div className="space-y-6">
          {/* Input Mode Toggle - only when the server has a model */}
          {aiAvailable && (
            <div className="flex items-center justify-center space-x-2 p-1 bg-white/5 rounded-xl">
              <button
                onClick={() => setInputMode('ai')}
                className={`flex-1 flex items-center justify-center space-x-2 py-2.5 px-4 rounded-lg font-medium transition-colors cursor-pointer ${
                  inputMode === 'ai'
                    ? 'bg-primary-500 text-[#06140F]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
                </svg>
                <span>{t('create.aiParse')}</span>
              </button>
              <button
                onClick={() => setInputMode('manual')}
                className={`flex-1 flex items-center justify-center space-x-2 py-2.5 px-4 rounded-lg font-medium transition-colors cursor-pointer ${
                  inputMode === 'manual'
                    ? 'bg-white/10 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 7.5l3 2.25-3 2.25m4.5 0h3m-9 8.25h13.5A2.25 2.25 0 0021 18V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v12a2.25 2.25 0 002.25 2.25z" />
                </svg>
                <span>{t('create.manual')}</span>
              </button>
            </div>
          )}

          {/* AI Natural Language Input */}
          {inputMode === 'ai' && aiAvailable && (
            <div className="space-y-4">
              <div>
                <label htmlFor="cr-nl" className="block text-sm font-medium text-slate-300 mb-2">
                  {t('create.describeLabel')}
                </label>
                <textarea
                  id="cr-nl"
                  name="intent"
                  autoComplete="off"
                  value={naturalLanguageInput}
                  onChange={(e) => setNaturalLanguageInput(e.target.value)}
                  placeholder={t('create.describePlaceholder')}
                  rows={3}
                  className="input-field text-sm resize-none"
                  disabled={isParsingAI}
                />
              <div className="mt-2 p-3 bg-white/5 rounded-lg">
                <p className="text-xs text-slate-400 mb-2">{t('create.knownNames')}</p>
                <div className="flex flex-wrap gap-2">
                  {['DemoUSD', 'WMON'].map(t => (
                    <span key={t} className="px-2 py-0.5 text-xs bg-primary-500/20 text-primary-300 rounded">
                      {t}
                    </span>
                  ))}
                  {['Permit2'].map(p => (
                    <span key={p} className="px-2 py-0.5 text-xs bg-cyan-500/20 text-cyan-300 rounded">
                      {p}
                    </span>
                  ))}
                </div>
              </div>
              </div>

              {aiParseError && (
                <div className="p-3 bg-crypto-red/10 border border-crypto-red/20 rounded-xl">
                  <p className="text-sm text-crypto-red">
                    {aiParseError.includes('Missing information')
                      ? t('create.missingInfo')
                      : aiParseError}
                  </p>
                </div>
              )}

              {aiReasoning && (
                <div className="p-3 bg-primary-500/10 border border-primary-500/20 rounded-xl">
                  <span className="text-xs text-primary-400">{t('create.modelReading')}</span>
                  <p className="text-sm text-slate-300 mt-1">{aiReasoning}</p>
                </div>
              )}

              <button
                onClick={handleAIParse}
                disabled={isParsingAI || !naturalLanguageInput.trim()}
                className="btn-primary w-full flex items-center justify-center space-x-2"
              >
                {isParsingAI ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>{signingIn ? t('create.signingIn') : t('create.aiParsing')}</span>
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
                    </svg>
                    <span>{t('create.aiSmartParse')}</span>
                  </>
                )}
              </button>

              <p className="text-xs text-slate-500 text-center">
                {t('create.aiHint')}
              </p>
            </div>
          )}

          {/* Manual Input Form */}
          {inputMode === 'manual' && (
            <>
          {/* Action Type Selector */}
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">{t('create.actionType')}</label>
            <div className="flex space-x-3">
              <button
                onClick={() => setActionType('APPROVE')}
                className={`flex-1 py-3 px-4 rounded-xl font-medium transition-colors cursor-pointer ${
                  actionType === 'APPROVE'
                    ? 'bg-primary-600 text-white'
                    : 'bg-white/5 text-slate-400 hover:bg-white/10'
                }`}
              >
                {t('create.approve')}
              </button>
              <button
                onClick={() => setActionType('BATCH_PAY')}
                className={`flex-1 py-3 px-4 rounded-xl font-medium transition-colors cursor-pointer ${
                  actionType === 'BATCH_PAY'
                    ? 'bg-primary-600 text-white'
                    : 'bg-white/5 text-slate-400 hover:bg-white/10'
                }`}
              >
                {t('create.batchPay')}
              </button>
            </div>
          </div>

          {actionType === 'APPROVE' ? (
            <>
              {/* Token Address */}
              <div>
                <label htmlFor="cr-token" className="block text-sm font-medium text-slate-300 mb-2">{t('create.tokenAddress')}</label>
                <input
                  id="cr-token"
                  name="token"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="0x…"
                  className="input-field font-mono text-sm"
                />
                {formErrors.token && (
                  <p className="text-crypto-red text-sm mt-1">{formErrors.token}</p>
                )}
              </div>

              {/* Spender Address */}
              <div>
                <label htmlFor="cr-spender" className="block text-sm font-medium text-slate-300 mb-2">{t('create.spenderAddress')}</label>
                <input
                  id="cr-spender"
                  name="spender"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={spender}
                  onChange={(e) => setSpender(e.target.value)}
                  placeholder="0x…"
                  className="input-field font-mono text-sm"
                />
                {formErrors.spender && (
                  <p className="text-crypto-red text-sm mt-1">{formErrors.spender}</p>
                )}
              </div>

              {/* Amount */}
              <div>
                <label htmlFor="cr-amount" className="block text-sm font-medium text-slate-300 mb-2">{t('create.amount')}</label>
                <div className="flex items-center space-x-3">
                  <input
                    id="cr-amount"
                    name="amount"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={isUnlimited ? 'Unlimited' : amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={t('create.amountPlaceholder')}
                    disabled={isUnlimited}
                    className={`input-field font-mono text-sm flex-1 ${isUnlimited ? 'opacity-50' : ''}`}
                  />
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      name="unlimited"
                      checked={isUnlimited}
                      onChange={(e) => setIsUnlimited(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-600 bg-slate-700 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-sm text-slate-400">{t('create.unlimited')}</span>
                  </label>
                </div>
                {formErrors.amount && (
                  <p className="text-crypto-red text-sm mt-1">{formErrors.amount}</p>
                )}
              </div>
            </>
          ) : (
            /* Batch Pay CSV */
            <div>
              <label htmlFor="cr-csv" className="block text-sm font-medium text-slate-300 mb-2">
                {t('create.csvLabel')}
              </label>
              <textarea
                id="cr-csv"
                name="recipients"
                autoComplete="off"
                spellCheck={false}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="0x1234…,1000000000000000000&#10;0x5678…,2000000000000000000"
                rows={6}
                className="input-field font-mono text-sm resize-none"
              />
              {formErrors.csv && (
                <p className="text-crypto-red text-sm mt-1">{formErrors.csv}</p>
              )}
              <p className="text-xs text-slate-500 mt-2">
                {t('create.csvHint')}
              </p>
            </div>
          )}

          <button
            onClick={handleAnalyzeRisk}
            className="btn-primary w-full"
          >
            {t('create.analyze')}
          </button>
            </>
          )}
        </div>
      ) : step === 'review' && riskResult ? (
        <div className="space-y-6">
          {/* Risk Card Component */}
          <RiskCard
            result={riskResult}
            aiExplanation={aiRiskExplanation}
          />

          {/* Liability Notice Component */}
          <LiabilityNotice
            notice={riskResult.liabilityNotice}
            riskScore={riskResult.riskScore}
            rulesTriggered={riskResult.rulesTriggered}
          />

          {submitError && (
            <div className="p-4 bg-crypto-red/10 border border-crypto-red/20 rounded-xl">
              <p className="text-sm text-crypto-red">{submitError}</p>
            </div>
          )}

          <div className="flex space-x-3">
            <button
              onClick={() => setStep('form')}
              className="btn-secondary flex-1"
            >
              {t('create.back')}
            </button>
            <button
              onClick={handleSubmit}
              className="btn-primary flex-1"
            >
              {t('create.createReceipt')}
            </button>
          </div>
        </div>
      ) : step === 'submitting' ? (
        <div className="text-center py-12">
          <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-white font-medium">{t('create.creating')}</p>
          <p className="text-sm text-slate-400 mt-2">{t('create.confirmWallet')}</p>
        </div>
      ) : step === 'success' ? (
        <div className="text-center py-8">
          <div className="w-16 h-16 bg-crypto-green/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-crypto-green" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-white mb-2">{t('create.created')}</h3>
          <p className="text-slate-400 mb-6">{t('create.createdBody', { network: ACTIVE_CHAIN.name })}</p>

          <div className="text-left space-y-3 p-4 bg-white/5 rounded-xl mb-6">
            <div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">{t('create.receiptId')}</p>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(receiptId || '');
                  }}
                  className="text-xs text-primary-400 hover:text-primary-300 cursor-pointer"
                >
                  {t('create.copy')}
                </button>
              </div>
              <p className="font-mono text-lg text-white font-bold">#{receiptId}</p>
              <p className="text-xs text-amber-400 mt-1">
                {t('create.saveId')}
              </p>
            </div>
            <div className="pt-3 border-t border-white/10">
              <p className="text-xs text-slate-500">{t('create.txHash')}</p>
              <a
                href={`${ACTIVE_CHAIN.blockExplorer}/tx/${txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-sm text-white break-all underline underline-offset-2 hover:text-primary-300"
              >
                {txHash}
              </a>
            </div>
          </div>

          <div className="flex space-x-3">
            <button
              onClick={() => {
                if (receiptId && address) {
                  const digest = getDigest(receiptId);
                  if (digest) {
                    exportAndDownload(receiptId, digest, address, txHash || undefined);
                  }
                }
              }}
              className="btn-secondary flex-1 flex items-center justify-center space-x-2"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
              <span>{t('create.exportEvidence')}</span>
            </button>
            <Link to={`/receipt/${receiptId}`} onClick={handleClose} className="btn-primary flex-1 text-center">
              {t('create.openReceipt')}
            </Link>
          </div>
        </div>
      ) : null}
    </Modal>
  );
};
