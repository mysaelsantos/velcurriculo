import React from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';

interface Props {
  currentUser: any;
}

export default function ConfiguracaoFiscal(_props: Props) {
  const [searchParams] = useSearchParams();
  const unitId = searchParams.get('unitId');
  const target = unitId
    ? `/nota-fiscal?tab=config&unitId=${encodeURIComponent(unitId)}`
    : '/nota-fiscal?tab=config';

  return <Navigate to={target} replace />;
}
