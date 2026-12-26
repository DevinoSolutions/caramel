import EmailLayout, { EmailButton, EmailNotice, text } from './EmailLayout'

interface VerificationEmailProps {
    url: string
}

export default function VerificationRequestTemplate({
    url,
}: VerificationEmailProps) {
    return (
        <EmailLayout previewText="The link works for one hour.">
            <h1 style={text.heading}>Confirm your email</h1>
            <p style={text.body}>
                Confirm your address to finish signing up. In the Caramel button
                in your browser you then see all the codes it has for a shop,
                not only the first few.
            </p>

            <EmailButton href={url}>Confirm my email</EmailButton>

            <p style={text.body}>
                Did you come from there? Go back to your shop and open it again.
                If it still asks you to log in, use the email address and
                password you signed up with.
            </p>
            <p style={text.body}>
                In shops it knows, the button tries codes for you at checkout.
                Some won&apos;t work, and if none does, it tells you so.
            </p>

            <EmailNotice>
                The link works for <strong>1 hour</strong>. If you didn&apos;t
                sign up for Caramel, ignore this email.
            </EmailNotice>

            <div style={text.divider} />

            <p style={text.small}>
                If the button doesn&apos;t work, copy and paste this link into
                your browser:
            </p>
            <p
                style={{
                    ...text.small,
                    wordBreak: 'break-all' as const,
                    color: '#ea6925',
                    marginTop: '6px',
                }}
            >
                {url}
            </p>
        </EmailLayout>
    )
}
