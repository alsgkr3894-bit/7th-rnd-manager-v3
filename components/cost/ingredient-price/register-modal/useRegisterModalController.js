import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { getAllSuppliers } from '@/lib/cost/suppliers/store';
import {
  buildInitialRegisterForm,
  buildRegisterCategoryOptions,
  buildRegisterPayload,
  validateRegisterForm,
} from './registerModalUtils';

export function useRegisterModalController({ row, onSave, extraCategories }) {
  const existing = row.meta;
  const categoryOptions = useMemo(
    () => buildRegisterCategoryOptions(extraCategories),
    [extraCategories]
  );
  const [form, setForm] = useState(() => buildInitialRegisterForm(row, categoryOptions));
  const [suppliers, setSuppliers] = useState([]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const mountedRef = useMounted();

  useEffect(() => {
    let ignore = false;

    getAllSuppliers()
      .then(rows => {
        if (!ignore) setSuppliers(rows);
      })
      .catch(err => {
        console.warn('[RegisterModal] 공급업체 목록 로드 실패:', err);
      });

    return () => {
      ignore = true;
    };
  }, []);

  const setField = useCallback((field, value) => {
    setForm(prev => ({ ...prev, [field]: value }));
  }, []);

  const toggleCategoryMode = useCallback(() => {
    setForm(prev => ({ ...prev, customCat: !prev.customCat, category: '' }));
  }, []);

  const handleSupplierChange = useCallback(
    event => {
      const value = event.target.value;
      if (!value) {
        setForm(prev => ({ ...prev, supplierId: '', supplierName: '' }));
        return;
      }

      const id = Number(value);
      const found = suppliers.find(supplier => supplier.id === id);
      setForm(prev => ({
        ...prev,
        supplierId: id,
        supplierName: found ? found.name : '',
      }));
    },
    [suppliers]
  );

  const handleSubmit = useCallback(
    async event => {
      event.preventDefault();
      const validated = validateRegisterForm(form);
      if (Object.keys(validated.errors).length > 0) {
        setErrors(validated.errors);
        return;
      }

      setErrors({});
      setSaving(true);
      try {
        const payload = buildRegisterPayload({ row, form, validated });
        await onSave(payload);
      } catch {
        // 실패 안내는 저장한 쪽(onSave)이 토스트로 띄운다 — 입력값이 남도록 창은 열어 둔다
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [form, mountedRef, onSave, row]
  );

  return {
    existing,
    categoryOptions,
    form,
    suppliers,
    saving,
    errors,
    setField,
    toggleCategoryMode,
    handleSupplierChange,
    handleSubmit,
  };
}
