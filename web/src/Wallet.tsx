import '@rainbow-me/rainbowkit/styles.css'
import { ConnectButton, RainbowKitProvider, getDefaultConfig, lightTheme } from '@rainbow-me/rainbowkit'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider, http, useAccount, useBalance, useEnsName } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { getAccount, writeContract } from 'wagmi/actions'
import { CURRENCY, fmt } from '../currency.js'

// The chain allowlist: Sepolia only. Any other chain is refused and the wallet is asked to switch.
export const ALLOWED = [CURRENCY.chainId]
export const config = getDefaultConfig({
  appName: 'Guildhall',
  projectId: (import.meta.env.VITE_WC_ID as string | undefined) ?? 'fe34153f6b31c344d6cbcc7008c37144',
  chains: [sepolia],
  transports: { [sepolia.id]: http('https://ethereum-sepolia-rpc.publicnode.com') },
})
const client = new QueryClient()
const theme = lightTheme({ accentColor: '#111', accentColorForeground: '#fff', borderRadius: 'large', fontStack: 'system' })

export function WalletProvider({ children }: { children: React.ReactNode }) {
  return <WagmiProvider config={config}><QueryClientProvider client={client}><RainbowKitProvider theme={theme} initialChain={sepolia}>{children}</RainbowKitProvider></QueryClientProvider></WagmiProvider>
}

// ready = a wallet is connected and it is on Sepolia. Anything that moves money asks for this first.
export function useWallet() {
  const { address, isConnected, chainId } = useAccount()
  const wrong = isConnected && !ALLOWED.includes(chainId ?? 0)
  return { address, connected: isConnected, wrong, ready: isConnected && !wrong }
}

export function WalletBar() {
  const { address } = useAccount()
  const bal = useBalance({ address, chainId: sepolia.id, query: { enabled: !!address, refetchInterval: 15000 } })
  const ens = useEnsName({ address, chainId: sepolia.id, query: { enabled: !!address } })
  return (
    <ConnectButton.Custom>
      {({ account, chain, openConnectModal, openAccountModal, openChainModal, mounted }) => {
        if (!mounted) return null
        if (!account || !chain) return <div className="panel wallet"><button className="primary" onClick={openConnectModal}>Connect wallet</button><span className="hint">No wallet needed for a free job. Connect to fund one yourself.</span></div>
        if (chain.unsupported) return <div className="panel wallet"><span className="st MOCK">Wrong network</span><button className="primary" onClick={openChainModal}>Switch to Sepolia</button><button onClick={openAccountModal}>{account.displayName}</button></div>
        return (
          <div className="panel wallet">
            <span className="net">{CURRENCY.network}</span>
            <b>{bal.data ? fmt(bal.data.value) : '… ETH'}</b>
            <button onClick={openAccountModal}>{ens.data ?? account.displayName}</button>
          </div>
        )
      }}
    </ConnectButton.Custom>
  )
}

// the visitor's own wallet locks the bounty in the escrow: one post(id, title) call carrying the ETH
const escrowAbi = [{ type: 'function', name: 'post', stateMutability: 'payable', inputs: [{ name: 'id', type: 'uint256' }, { name: 'title', type: 'string' }], outputs: [] }] as const
export const walletAddress = () => { const a = getAccount(config); return a.isConnected && ALLOWED.includes(a.chainId ?? 0) ? a.address ?? null : null }
export const depositBounty = (escrow: string, id: string, title: string, budget: string) =>
  writeContract(config, { address: escrow as `0x${string}`, abi: escrowAbi, functionName: 'post', args: [BigInt(id), title], value: BigInt(budget), chainId: sepolia.id })
