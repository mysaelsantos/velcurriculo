import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QRCodeProps {
  phone: string;
  show: boolean;
  linkedin?: string;
  showLinkedin?: boolean;
}

const QRCodeComponent: React.FC<QRCodeProps> = ({ phone, show, linkedin, showLinkedin }) => {
  const [whatsappQrUrl, setWhatsappQrUrl] = useState<string | null>(null);
  const [linkedinQrUrl, setLinkedinQrUrl] = useState<string | null>(null);

  useEffect(() => {
    const generateWhatsappQR = async () => {
      if (!show) {
        setWhatsappQrUrl(null);
        return;
      }

      const cleanedPhone = phone.replace(/\D/g, '');
      
      if (cleanedPhone.length < 10 || cleanedPhone.length > 11) {
        setWhatsappQrUrl(null);
        return;
      }

      const finalPhone = `55${cleanedPhone}`;
      // --- ALTERAÇÃO AQUI: Mensagem pré-definida codificada para URL ---
      const message = encodeURIComponent("Olá! Vi seu currículo e gostaria de entrar em contato.");
      const whatsappLink = `https://wa.me/${finalPhone}?text=${message}`;

      try {
        const dataUrl = await QRCode.toDataURL(whatsappLink, {
          errorCorrectionLevel: 'M',
          margin: 0,
          width: 80,
        });
        setWhatsappQrUrl(dataUrl);
      } catch (err) {
        console.error('Error generating WhatsApp QR Code:', err);
        setWhatsappQrUrl(null);
      }
    };

    const generateLinkedinQR = async () => {
        if (!showLinkedin || !linkedin) {
            setLinkedinQrUrl(null);
            return;
        }

        let link = linkedin.trim();
        if(!link.startsWith('http')) {
            link = `https://${link}`;
        }

        try {
            const dataUrl = await QRCode.toDataURL(link, {
                errorCorrectionLevel: 'M',
                margin: 0,
                width: 80,
            });
            setLinkedinQrUrl(dataUrl);
        } catch (err) {
            console.error('Error generating LinkedIn QR Code:', err);
            setLinkedinQrUrl(null);
        }
    };

    generateWhatsappQR();
    generateLinkedinQR();
  }, [phone, show, linkedin, showLinkedin]);

  if (!whatsappQrUrl && !linkedinQrUrl) return null;

  return (
    <div id="whatsapp-qr-code-container" style={{ 
        position: 'static',
        bottom: 'auto',
        right: 'auto',
        display: 'flex', 
        flexDirection: 'row', 
        gap: '15px', 
        alignItems: 'center', 
        justifyContent: 'center',
        pointerEvents: 'none',
        backgroundColor: 'white',
        // CORREÇÃO DE PROPORÇÃO: Padding uniforme e menor
        padding: '10px', 
        borderRadius: '8px',
        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)', 
        border: '1px solid #e5e7eb',
        maxWidth: '100%',
        minWidth: 'fit-content'
    }}>
       {linkedinQrUrl && (
          <div className="flex flex-col items-center" style={{ width: 'auto', flexShrink: 0 }}>
              <img
                src="/linkedin.png"
                alt="LinkedIn"
                style={{ width: '20px', height: '20px', marginBottom: '4px', objectFit: 'contain', display: 'block' }}
              />
              <img 
                id="qr-code-linkedin-img" 
                alt="QR LinkedIn" 
                src={linkedinQrUrl} 
                style={{ width: '65px', height: '65px', objectFit: 'contain', display: 'block' }}
              />
          </div>
       )}
       {whatsappQrUrl && (
          <div className="flex flex-col items-center" style={{ width: 'auto', flexShrink: 0 }}>
              <img
                src="/whatsapp.png"
                alt="WhatsApp"
                style={{ width: '20px', height: '20px', marginBottom: '4px', objectFit: 'contain', display: 'block' }}
              />
              <img 
                id="qr-code-img" 
                alt="QR WhatsApp" 
                src={whatsappQrUrl} 
                style={{ width: '65px', height: '65px', objectFit: 'contain', display: 'block' }}
              />
          </div>
      )}
    </div>
  );
};

export default QRCodeComponent;
